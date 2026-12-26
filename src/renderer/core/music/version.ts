import { ref } from 'vue'
import { unwrapMusicInfo } from '@renderer/store/list/listManage/rawUnwrap'
import {
  MAX_MANUAL_VERSION_TS,
  compareManualVersionChoice,
  decodeManualVersionRecord,
  getVersionUpdatedAt,
  hasExplicitVersionPreference,
  isPlainObject,
  isValidManualVersionTimestamp,
  isValidOnlineVersionTarget,
  mergeVersionPreferences,
  stripNestedVersionPreference,
  type ManualVersionPrefsPayload,
  type ManualVersionRecord,
} from '@common/utils/musicVersion'

export { mergeVersionPreferences, type ManualVersionPrefsPayload, type ManualVersionRecord }

/** Compile-time narrowed manual version produced exclusively by createManualVersion. */
export type ConfirmedManualVersion<T extends LX.Music.MusicInfo = LX.Music.MusicInfo> = T & {
  meta: T['meta'] & {
    toggleMusicInfo: LX.Music.MusicInfoOnline | null
    manualVersionPinned: true
    manualVersionUpdatedAt: number
  }
}

const manualVersionPrefs = new Map<string, ManualVersionRecord>()
const manualVersionPrefsRev = ref(0)
const originalPreviewObjects = new WeakSet<object>()
let lastManualVersionTs = 0

const advanceManualVersionClock = (ts: number): void => {
  if (isValidManualVersionTimestamp(ts) && ts > lastManualVersionTs) {
    lastManualVersionTs = ts
  }
}

const nextManualVersionTimestamp = (): number => {
  const now = Date.now()
  const base = isValidManualVersionTimestamp(now) ? now : 1
  const next = Math.max(base, lastManualVersionTs + 1)
  if (next > MAX_MANUAL_VERSION_TS) throw new Error('manual version timestamp overflow')
  lastManualVersionTs = next
  return next
}

const toRecordFromConfirmed = (updated: ConfirmedManualVersion): ManualVersionRecord => ({
  toggleMusicInfo: updated.meta.toggleMusicInfo == null
    ? null
    : stripNestedVersionPreference(unwrapMusicInfo(updated.meta.toggleMusicInfo)),
  updatedAt: updated.meta.manualVersionUpdatedAt,
})

const buildPayloadFromMap = (entries: ReadonlyMap<string, ManualVersionRecord>): ManualVersionPrefsPayload => {
  const records: Record<string, ManualVersionRecord> = {}
  for (const id of Array.from(entries.keys()).sort()) {
    const rec = entries.get(id)
    if (rec) records[id] = rec
  }
  return { version: 1, records }
}

/** Collection/download identity and the user's preferred recording are distinct. */
export const getOriginalMusicInfo = (music: LX.Music.MusicInfo | LX.Download.ListItem): LX.Music.MusicInfo =>
  'progress' in music ? music.metadata.musicInfo : music

/** Actual recording bound to a download task (used when playing/resuming/tagging a downloaded or partial file). */
export const getDownloadBoundMusicInfo = (downloadInfo: LX.Download.ListItem): LX.Music.MusicInfoOnline => {
  const original = downloadInfo.metadata.musicInfo
  if (original.meta && 'downloadBoundMusicInfo' in original.meta) {
    return original.meta.downloadBoundMusicInfo ?? original
  }
  const legacyTarget = original.meta?.toggleMusicInfo
  if (legacyTarget != null && isValidOnlineVersionTarget(original.id, legacyTarget)) {
    return legacyTarget
  }
  return original
}

export const hasGlobalManualVersionPref = (music: LX.Music.MusicInfo | LX.Download.ListItem): boolean => {
  void manualVersionPrefsRev.value
  const original = getOriginalMusicInfo(music)
  if (!original || typeof original !== 'object') return false
  return manualVersionPrefs.has(original.id)
}

/** Returns true only for transient in-memory original-version preview objects created by the chooser modal. */
export const isOriginalPreviewVersion = (music: LX.Music.MusicInfo | LX.Download.ListItem): boolean =>
  originalPreviewObjects.has(getOriginalMusicInfo(music))

/** Transient non-persistent preview of original recording; cannot leak confirmed metadata if collected. */
export const createOriginalPreviewVersion = <T extends LX.Music.MusicInfo>(original: T): T => {
  const meta = { ...original.meta, toggleMusicInfo: null }
  delete meta.manualVersionPinned
  delete meta.manualVersionUpdatedAt
  const preview: T = { ...original, meta }
  originalPreviewObjects.add(preview)
  return preview
}

export const getPreferredMusicInfo = (music: LX.Music.MusicInfo | LX.Download.ListItem): LX.Music.MusicInfo => {
  void manualVersionPrefsRev.value
  const original = getOriginalMusicInfo(music)
  if (!original || typeof original !== 'object') return original
  if (originalPreviewObjects.has(original)) return original
  const globalRec = manualVersionPrefs.get(original.id)
  const validRowToggle = original.meta?.toggleMusicInfo != null && isValidOnlineVersionTarget(original.id, original.meta.toggleMusicInfo)
    ? original.meta.toggleMusicInfo
    : null
  if (!globalRec) return validRowToggle ?? original
  if (hasExplicitVersionPreference(original)) {
    const rowRec = {
      toggleMusicInfo: validRowToggle,
      updatedAt: getVersionUpdatedAt(original),
    }
    if (compareManualVersionChoice(rowRec, globalRec) > 0) {
      return validRowToggle ?? original
    }
  }
  return globalRec.toggleMusicInfo ?? original
}

/** Legacy preferences remain playable; only an explicit user confirmation creates a manual pin. */
export const getVersionPreference = (music: LX.Music.MusicInfo | LX.Download.ListItem): 'manual' | 'legacy' | 'original' => {
  void manualVersionPrefsRev.value
  const original = getOriginalMusicInfo(music)
  if (!original || typeof original !== 'object') return 'original'
  if (originalPreviewObjects.has(original)) return 'original'
  const globalRec = manualVersionPrefs.get(original.id)
  const validRowToggle = original.meta?.toggleMusicInfo != null && isValidOnlineVersionTarget(original.id, original.meta.toggleMusicInfo)
    ? original.meta.toggleMusicInfo
    : null
  if (!globalRec) {
    if (!hasExplicitVersionPreference(original)) return 'original'
    return original.meta?.manualVersionPinned ? 'manual' : validRowToggle ? 'legacy' : 'original'
  }
  if (hasExplicitVersionPreference(original)) {
    const rowRec = {
      toggleMusicInfo: validRowToggle,
      updatedAt: getVersionUpdatedAt(original),
    }
    if (compareManualVersionChoice(rowRec, globalRec) > 0) {
      return original.meta?.manualVersionPinned ? 'manual' : 'legacy'
    }
  }
  return 'manual'
}

export const createManualVersion = <T extends LX.Music.MusicInfo>(original: T, selected: LX.Music.MusicInfo): ConfirmedManualVersion<T> => {
  advanceManualVersionClock(getVersionUpdatedAt(original))
  const manualVersionUpdatedAt = nextManualVersionTimestamp()
  if (selected.id === original.id) {
    return {
      ...original,
      meta: {
        ...original.meta,
        toggleMusicInfo: null,
        manualVersionPinned: true,
        manualVersionUpdatedAt,
      },
    }
  }
  if (selected.source === 'local') throw new Error('selected version must be online')
  const preferred = stripNestedVersionPreference(unwrapMusicInfo(selected))
  return {
    ...original,
    meta: {
      ...original.meta,
      toggleMusicInfo: preferred,
      manualVersionPinned: true,
      manualVersionUpdatedAt,
    },
  }
}

/** Hydrate validated preferences from persisted payload and advance the local monotonic clock. */
export const hydrateManualVersionPrefs = (raw: unknown): void => {
  manualVersionPrefs.clear()
  if (isPlainObject(raw) && raw.version === 1 && isPlainObject(raw.records)) {
    for (const [originalId, entry] of Object.entries(raw.records)) {
      const decoded = decodeManualVersionRecord(originalId, entry)
      if (!decoded) continue
      const normalized: ManualVersionRecord = {
        toggleMusicInfo: decoded.toggleMusicInfo == null ? null : unwrapMusicInfo(decoded.toggleMusicInfo),
        updatedAt: decoded.updatedAt,
      }
      manualVersionPrefs.set(originalId, normalized)
      advanceManualVersionClock(normalized.updatedAt)
    }
  }
  manualVersionPrefsRev.value++
}

/** Build the candidate persisted payload for a confirmed manual version without mutating live memory yet. */
export const buildSnapshotWithManualVersion = (
  updated: ConfirmedManualVersion,
): { payload: ManualVersionPrefsPayload, record: ManualVersionRecord } => {
  const record = toRecordFromConfirmed(updated)
  advanceManualVersionClock(record.updatedAt)
  const existing = manualVersionPrefs.get(updated.id)
  if (existing && compareManualVersionChoice(record, existing) <= 0) {
    return {
      payload: buildPayloadFromMap(manualVersionPrefs),
      record: existing,
    }
  }
  const next = new Map(manualVersionPrefs)
  next.set(updated.id, record)
  return {
    payload: buildPayloadFromMap(next),
    record,
  }
}

/** Plan reconciled updates from synced rows that carry explicit pin + valid timestamp; returns null if unchanged. */
export const planRemoteManualVersionReconcile = (
  musicInfos: readonly LX.Music.MusicInfo[],
): { payload: ManualVersionPrefsPayload, updates: Map<string, ManualVersionRecord> } | null => {
  const updates = new Map<string, ManualVersionRecord>()
  for (const item of musicInfos) {
    if (!item || item.meta?.manualVersionPinned !== true) continue
    const decoded = decodeManualVersionRecord(item.id, {
      toggleMusicInfo: item.meta.toggleMusicInfo ?? null,
      updatedAt: item.meta.manualVersionUpdatedAt,
    })
    if (!decoded) continue
    const normalized: ManualVersionRecord = {
      toggleMusicInfo: decoded.toggleMusicInfo == null ? null : unwrapMusicInfo(decoded.toggleMusicInfo),
      updatedAt: decoded.updatedAt,
    }
    advanceManualVersionClock(normalized.updatedAt)
    const current = updates.get(item.id) ?? manualVersionPrefs.get(item.id)
    if (!current || compareManualVersionChoice(normalized, current) > 0) {
      updates.set(item.id, normalized)
    }
  }
  if (!updates.size) return null
  const next = new Map(manualVersionPrefs)
  for (const [id, rec] of updates) next.set(id, rec)
  return {
    payload: buildPayloadFromMap(next),
    updates,
  }
}

/** Plan reconciled updates from a ManualVersionPrefsPayload (backup import or remote sync); returns null if unchanged. */
export const planPayloadManualVersionMerge = (
  raw: unknown,
): { payload: ManualVersionPrefsPayload, updates: Map<string, ManualVersionRecord> } | null => {
  if (!isPlainObject(raw) || raw.version !== 1 || !isPlainObject(raw.records)) return null
  const updates = new Map<string, ManualVersionRecord>()
  for (const [originalId, entry] of Object.entries(raw.records)) {
    const decoded = decodeManualVersionRecord(originalId, entry)
    if (!decoded) continue
    const normalized: ManualVersionRecord = {
      toggleMusicInfo: decoded.toggleMusicInfo == null ? null : unwrapMusicInfo(decoded.toggleMusicInfo),
      updatedAt: decoded.updatedAt,
    }
    advanceManualVersionClock(normalized.updatedAt)
    const current = updates.get(originalId) ?? manualVersionPrefs.get(originalId)
    if (!current || compareManualVersionChoice(normalized, current) > 0) {
      updates.set(originalId, normalized)
    }
  }
  if (!updates.size) return null
  const next = new Map(manualVersionPrefs)
  for (const [id, rec] of updates) next.set(id, rec)
  return {
    payload: buildPayloadFromMap(next),
    updates,
  }
}

/** Commit pre-validated updates into live reactive memory (called only after durable save succeeds). */
export const commitManualVersionRecords = (updates: ReadonlyMap<string, ManualVersionRecord>): void => {
  if (!updates.size) return
  for (const [id, rec] of updates) {
    manualVersionPrefs.set(id, rec)
    advanceManualVersionClock(rec.updatedAt)
  }
  manualVersionPrefsRev.value++
}

/** Direct in-memory setter for unit tests and local memory sync after confirmed creation. */
export const setManualVersionPreference = (updated: ConfirmedManualVersion): ManualVersionRecord => {
  const record = toRecordFromConfirmed(updated)
  commitManualVersionRecords(new Map([[updated.id, record]]))
  return record
}

export const exportManualVersionPrefsSnapshot = (): ManualVersionPrefsPayload => {
  return buildPayloadFromMap(manualVersionPrefs)
}

export const resetManualVersionPrefs = (): void => {
  manualVersionPrefs.clear()
  lastManualVersionTs = 0
  manualVersionPrefsRev.value++
}
