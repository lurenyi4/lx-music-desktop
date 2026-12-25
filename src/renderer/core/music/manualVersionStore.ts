import { getManualVersionPrefs, saveManualVersionPrefs } from '@renderer/utils/ipc'
import { compareManualVersionChoice, decodeManualVersionRecord, isPlainObject } from '@common/utils/musicVersion'
import {
  buildSnapshotWithManualVersion,
  commitManualVersionRecords,
  createManualVersion,
  exportManualVersionPrefsSnapshot,
  hydrateManualVersionPrefs,
  planPayloadManualVersionMerge,
  planRemoteManualVersionReconcile,
  type ConfirmedManualVersion,
  type ManualVersionPrefsPayload,
} from './version'

export interface ManualVersionStorage {
  load: () => Promise<unknown>
  save: (payload: ManualVersionPrefsPayload) => Promise<void>
}

export const createManualVersionStore = (storage: ManualVersionStorage) => {
  let hydrated = false
  let hydrateFailed = false
  let initPromise: Promise<void> | null = null
  let writeChain: Promise<void> = Promise.resolve()
  const inFlightLocalKeys = new Set<string>()

  const initManualVersionPrefs = async(): Promise<void> => {
    if (hydrated) return
    initPromise ??= (async() => {
      try {
        const raw = await storage.load()
        hydrateManualVersionPrefs(raw)
        hydrated = true
      } catch (err) {
        hydrateFailed = true
        hydrated = true
        console.warn('[manualVersionStore] 读取全局换源偏好失败，本次会话进入只读降级态以保护磁盘历史', err)
      } finally {
        initPromise = null
      }
    })()
    await initPromise
  }

  /**
   * Single type-checked confirmation facade:
   * serializes inside writeChain, awaits single-flight hydration, persists global JSON first
   * (preventing SQLite/broadcast split-brain on disk errors), updates SQLite with row-existence
   * verification (rolling back JSON on DB failure/deleted row), then commits live global memory.
   */
  const confirmManualVersion = async<T extends LX.Music.MusicInfo>(
    listId: string,
    original: T,
    selected: LX.Music.MusicInfo,
    updateList: (items: LX.List.ListActionMusicUpdate) => Promise<LX.List.ListActionMusicUpdate> | Promise<void>,
  ): Promise<ConfirmedManualVersion<T>> => {
    await initManualVersionPrefs()
    if (hydrateFailed) {
      throw new Error('manual version prefs store is degraded')
    }
    const task = writeChain.then(async(): Promise<ConfirmedManualVersion<T>> => {
      const prevPayload = exportManualVersionPrefsSnapshot()
      const updated = createManualVersion(original, selected)
      const { payload, record } = buildSnapshotWithManualVersion(updated)
      const flightKey = `${updated.id}@${updated.meta.manualVersionUpdatedAt}`
      inFlightLocalKeys.add(flightKey)
      try {
        await storage.save(payload)
        try {
          const effectiveList = await updateList([{ id: listId, musicInfo: updated }])
          if (Array.isArray(effectiveList)) {
            const matched = effectiveList.find(item => item.id === listId && item.musicInfo.id === updated.id)
            if (!matched) {
              throw new Error('target music row not found')
            }
            if (
              matched.musicInfo.meta?.manualVersionPinned === true &&
              matched.musicInfo.meta.manualVersionUpdatedAt !== updated.meta.manualVersionUpdatedAt
            ) {
              const reconciled = planRemoteManualVersionReconcile([matched.musicInfo])
              if (reconciled) {
                await storage.save(reconciled.payload)
                commitManualVersionRecords(reconciled.updates)
              } else {
                commitManualVersionRecords(new Map([[updated.id, record]]))
              }
              return matched.musicInfo as ConfirmedManualVersion<T>
            }
          }
        } catch (err) {
          await storage.save(prevPayload).catch(rollbackErr => {
            console.warn('[manualVersionStore] 回滚全局换源偏好失败', rollbackErr)
          })
          throw err
        }
        commitManualVersionRecords(new Map([[updated.id, record]]))
        return updated
      } finally {
        inFlightLocalKeys.delete(flightKey)
      }
    })
    writeChain = task.then(() => {}, () => {})
    return task
  }

  /** Reconcile explicit manual versions carried by synced/imported list broadcasts. */
  const reconcileSyncedManualVersions = async(musicInfos: readonly LX.Music.MusicInfo[]): Promise<void> => {
    const candidates = musicInfos.filter(item => {
      if (!item || item.meta?.manualVersionPinned !== true) return false
      const ts = item.meta.manualVersionUpdatedAt
      if (typeof ts !== 'number') return false
      return !inFlightLocalKeys.has(`${item.id}@${ts}`)
    })
    if (!candidates.length) return
    await initManualVersionPrefs()
    if (hydrateFailed) return
    const task = writeChain.then(async() => {
      const plan = planRemoteManualVersionReconcile(candidates)
      if (!plan) return
      try {
        await storage.save(plan.payload)
      } catch (err) {
        // 远端同步时主进程 ListEvent 已先落盘 data.json；若渲染端二次写盘失败但磁盘已包含对应记录，仍应立即同步内存
        const diskRaw = await storage.load().catch(() => null)
        const diskRecords = isPlainObject(diskRaw) && diskRaw.version === 1 && isPlainObject(diskRaw.records)
          ? diskRaw.records
          : null
        const allPersistedOnDisk = diskRecords != null && Array.from(plan.updates.entries()).every(([id, rec]) => {
          const decoded = decodeManualVersionRecord(id, diskRecords[id])
          return decoded != null && compareManualVersionChoice(decoded, rec) >= 0
        })
        if (!allPersistedOnDisk) throw err
        console.warn('[manualVersionStore] 渲染端归并复写失败，已确认磁盘存在同步偏好并刷新内存', err)
      }
      commitManualVersionRecords(plan.updates)
    })
    writeChain = task.catch((err) => {
      console.warn('[manualVersionStore] 归并同步换源偏好失败', err)
    })
    await task.catch(() => {})
  }

  /** Monotonically merge a backup/imported ManualVersionPrefsPayload and persist to disk. */
  const mergeManualVersionPrefs = async(rawPayload: unknown): Promise<ManualVersionPrefsPayload> => {
    await initManualVersionPrefs()
    if (hydrateFailed) return exportManualVersionPrefsSnapshot()
    const task = writeChain.then(async() => {
      const plan = planPayloadManualVersionMerge(rawPayload)
      if (!plan) return exportManualVersionPrefsSnapshot()
      await storage.save(plan.payload)
      commitManualVersionRecords(plan.updates)
      return plan.payload
    })
    writeChain = task.then(() => {}, () => {})
    return task
  }

  /** Apply a payload already persisted by main-process remote sync into reactive memory without echoing back to disk. */
  const applyRemoteManualVersionPrefs = async(rawPayload: unknown): Promise<void> => {
    await initManualVersionPrefs()
    if (hydrateFailed) return
    const task = writeChain.then(async() => {
      const plan = planPayloadManualVersionMerge(rawPayload)
      if (!plan) return
      commitManualVersionRecords(plan.updates)
    })
    writeChain = task.catch((err) => {
      console.warn('[manualVersionStore] 应用远端换源偏好失败', err)
    })
    await task.catch(() => {})
  }

  return {
    initManualVersionPrefs,
    confirmManualVersion,
    reconcileSyncedManualVersions,
    mergeManualVersionPrefs,
    applyRemoteManualVersionPrefs,
    isDegraded: () => hydrateFailed,
    isHydrated: () => hydrated,
  }
}

const defaultStore = createManualVersionStore({
  load: async() => getManualVersionPrefs(),
  save: async(payload) => saveManualVersionPrefs(payload),
})

export const initManualVersionPrefs = defaultStore.initManualVersionPrefs
export const confirmManualVersion = defaultStore.confirmManualVersion
export const reconcileSyncedManualVersions = defaultStore.reconcileSyncedManualVersions
export const mergeManualVersionPrefs = defaultStore.mergeManualVersionPrefs
export const applyRemoteManualVersionPrefs = defaultStore.applyRemoteManualVersionPrefs
