import {
  MAX_MANUAL_VERSION_TS,
  applyVersionPreferenceFrom,
  compareManualVersionChoice,
  getVersionUpdatedAt,
  hasExplicitVersionPreference,
} from '@common/utils/musicVersion'

/**
 * 首次同步（无快照）的列表元数据空值填充：
 * 来源侧未携带（旧版本设备无此字段）或为空字符串时保留目标侧（本地）值，
 * 避免 mergeList/overwriteList 首次同步后封面/简介/作者被 NULL 覆盖丢失。
 * 与快照路径 mergeListField 的「远端空值保留本地」语义一致，但无快照可比对时不做三向选择。
 */

/** 单字段空值保留：source 为 null/undefined/'' 时回退 target。 */
export const fillMetaField = (source: string | null | undefined, target: string | null | undefined): string | null => {
  return source == null || source == '' ? (target ?? null) : source
}

/** 用目标列表填充来源列表的空元数据字段（原地写回来源对象，与 sync 合并流程的引用语义一致）。 */
export const fillUserListMeta = (source: LX.List.UserListInfo, target: LX.List.UserListInfo): void => {
  source.cover = fillMetaField(source.cover, target.cover)
  source.desc = fillMetaField(source.desc, target.desc)
  source.author = fillMetaField(source.author, target.author)
}

const serializeBaseFields = (item: LX.Music.MusicInfo): string => {
  const meta = { ...item.meta }
  delete meta.toggleMusicInfo
  delete meta.manualVersionPinned
  delete meta.manualVersionUpdatedAt
  return JSON.stringify({ ...item, meta })
}

const serializeVersionState = (item: LX.Music.MusicInfo): string => {
  return JSON.stringify({
    toggleMusicInfo: item.meta?.toggleMusicInfo ?? null,
    manualVersionPinned: item.meta?.manualVersionPinned === true,
    manualVersionUpdatedAt: getVersionUpdatedAt(item),
  })
}

const advanceOldClientRemoteTimestamp = <T extends LX.Music.MusicInfo>(
  remoteItem: T,
  snapshotItem: LX.Music.MusicInfo | undefined,
): T => {
  if (!snapshotItem || remoteItem.meta?.manualVersionPinned !== true) return remoteItem
  const snapTs = getVersionUpdatedAt(snapshotItem)
  const remoteTs = getVersionUpdatedAt(remoteItem)
  if (snapTs > 0 && remoteTs <= snapTs) {
    const nextTs = Math.min(MAX_MANUAL_VERSION_TS, Math.max(Date.now(), snapTs + 1))
    return {
      ...remoteItem,
      meta: {
        ...remoteItem.meta,
        manualVersionUpdatedAt: nextTs,
      },
    }
  }
  return remoteItem
}

const mergeMusicItemFromSnapshot = (
  localItem: LX.Music.MusicInfo,
  remoteItem: LX.Music.MusicInfo,
  snapshotItem: LX.Music.MusicInfo | undefined,
): LX.Music.MusicInfo => {
  // Base fields follow standard 3-way rule: accept remote base updates when local base matches snapshot.
  const baseItem = snapshotItem && serializeBaseFields(localItem) === serializeBaseFields(snapshotItem)
    ? remoteItem
    : localItem

  const localHas = hasExplicitVersionPreference(localItem)
  const remoteHas = hasExplicitVersionPreference(remoteItem)

  // Missing fields on remote (old client or remote online refresh) must NEVER overwrite local version preference.
  if (!remoteHas) {
    return localHas ? applyVersionPreferenceFrom(baseItem, localItem) : baseItem
  }
  if (!localHas) {
    return applyVersionPreferenceFrom(baseItem, remoteItem)
  }

  const snapKey = snapshotItem && hasExplicitVersionPreference(snapshotItem) ? serializeVersionState(snapshotItem) : null
  const localKey = serializeVersionState(localItem)
  const remoteKey = serializeVersionState(remoteItem)

  let chosenVersionOwner: LX.Music.MusicInfo
  if (snapKey !== null && localKey === snapKey && remoteKey !== snapKey) {
    chosenVersionOwner = advanceOldClientRemoteTimestamp(remoteItem, snapshotItem)
  } else if (snapKey !== null && remoteKey === snapKey && localKey !== snapKey) {
    chosenVersionOwner = localItem
  } else if (localKey === remoteKey) {
    chosenVersionOwner = localItem
  } else {
    const cmp = compareManualVersionChoice(
      { toggleMusicInfo: remoteItem.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(remoteItem) },
      { toggleMusicInfo: localItem.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(localItem) },
    )
    chosenVersionOwner = cmp > 0 ? remoteItem : localItem
  }

  return applyVersionPreferenceFrom(baseItem, chosenVersionOwner)
}

/**
 * 断连重连三向快照合并列表曲目：
 * - 增删判定与排序保持原规则；
 * - 同 id 曲目的基础字段与手动换源版本三字段独立执行三向合并，区分“远端缺字段”与“远端显式恢复原版”，
 *   并对等时间戳冲突采用跨端确定性比较器收敛。
 */
export const mergeListDataFromSnapshot = (
  sourceList: LX.Music.MusicInfo[],
  targetList: LX.Music.MusicInfo[],
  snapshotList: LX.Music.MusicInfo[],
  addMusicLocationType: LX.AddMusicLocationType,
): LX.Music.MusicInfo[] => {
  const removedListIds = new Set<string | number>()
  const sourceMap = new Map<string | number, LX.Music.MusicInfo>()
  const targetMap = new Map<string | number, LX.Music.MusicInfo>()
  const snapshotMap = new Map<string | number, LX.Music.MusicInfo>()
  for (const m of sourceList) sourceMap.set(m.id, m)
  for (const m of targetList) targetMap.set(m.id, m)
  if (snapshotList) {
    for (const m of snapshotList) {
      snapshotMap.set(m.id, m)
      if (!sourceMap.has(m.id) || !targetMap.has(m.id)) removedListIds.add(m.id)
    }
  }

  const resolveItem = (item: LX.Music.MusicInfo): LX.Music.MusicInfo => {
    const localItem = sourceMap.get(item.id)
    const remoteItem = targetMap.get(item.id)
    if (localItem && remoteItem) {
      return mergeMusicItemFromSnapshot(localItem, remoteItem, snapshotMap.get(item.id))
    }
    return item
  }

  let newList
  const map = new Map<string | number, LX.Music.MusicInfo>()
  const ids = []
  switch (addMusicLocationType) {
    case 'top':
      newList = [...targetList, ...sourceList]
      for (let i = newList.length - 1; i > -1; i--) {
        const item = newList[i]
        if (map.has(item.id) || removedListIds.has(item.id)) continue
        ids.unshift(item.id)
        map.set(item.id, resolveItem(item))
      }
      break
    case 'bottom':
    default:
      newList = [...sourceList, ...targetList]
      for (const item of newList) {
        if (map.has(item.id) || removedListIds.has(item.id)) continue
        ids.push(item.id)
        map.set(item.id, resolveItem(item))
      }
      break
  }
  return ids.map(id => map.get(id)) as LX.Music.MusicInfo[]
}

/**
 * 断连重连跨歌单手动偏好归并：
 * 在单歌单成员删除丢弃某行前，先汇总双方所有歌单中的显式手动确认偏好（含已从歌单 X 删除但在另一端改源的记录），
 * 再按原曲 ID 传播到保留歌单（如歌单 Y）中对应的存活曲目，确保两端歌单与全局偏好一致。
 */
export const propagateCrossListManualVersions = (
  localListData: LX.Sync.List.ListData,
  remoteListData: LX.Sync.List.ListData,
  snapshot: LX.Sync.List.ListData,
  mergedListData: LX.Sync.List.ListData,
): void => {
  const winners = new Map<string, LX.Music.MusicInfo>()
  const consider = (candidate: LX.Music.MusicInfo) => {
    if (candidate.meta?.manualVersionPinned !== true) return
    const candidateTs = getVersionUpdatedAt(candidate)
    if (candidateTs <= 0) return
    const prev = winners.get(candidate.id)
    if (!prev) {
      winners.set(candidate.id, candidate)
      return
    }
    const cmp = compareManualVersionChoice(
      { toggleMusicInfo: candidate.meta.toggleMusicInfo ?? null, updatedAt: candidateTs },
      { toggleMusicInfo: prev.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(prev) },
    )
    if (cmp > 0) winners.set(candidate.id, candidate)
  }

  const collectFromListPair = (
    localList: readonly LX.Music.MusicInfo[],
    remoteList: readonly LX.Music.MusicInfo[],
    snapshotList: readonly LX.Music.MusicInfo[],
  ) => {
    const localMap = new Map<string, LX.Music.MusicInfo>()
    const snapMap = new Map<string, LX.Music.MusicInfo>()
    for (const item of localList) localMap.set(item.id, item)
    for (const item of snapshotList) snapMap.set(item.id, item)
    for (const item of localList) consider(item)
    for (const item of remoteList) {
      const snapItem = snapMap.get(item.id)
      const localItem = localMap.get(item.id)
      const snapKey = snapItem && hasExplicitVersionPreference(snapItem) ? serializeVersionState(snapItem) : null
      const localUnchanged = !localItem || (snapKey !== null && serializeVersionState(localItem) === snapKey)
      const normalized = snapKey !== null && localUnchanged && serializeVersionState(item) !== snapKey
        ? advanceOldClientRemoteTimestamp(item, snapItem)
        : item
      consider(normalized)
    }
  }

  collectFromListPair(localListData.defaultList, remoteListData.defaultList, snapshot.defaultList)
  collectFromListPair(localListData.loveList, remoteListData.loveList, snapshot.loveList)

  const localUsers = new Map(localListData.userList.map(l => [l.id, l.list]))
  const remoteUsers = new Map(remoteListData.userList.map(l => [l.id, l.list]))
  const snapUsers = new Map(snapshot.userList.map(l => [l.id, l.list]))
  const allUserListIds = new Set([...localUsers.keys(), ...remoteUsers.keys()])
  for (const listId of allUserListIds) {
    collectFromListPair(localUsers.get(listId) ?? [], remoteUsers.get(listId) ?? [], snapUsers.get(listId) ?? [])
  }

  if (!winners.size) return

  const applyToList = (list: LX.Music.MusicInfo[]): LX.Music.MusicInfo[] => {
    return list.map(item => {
      const winner = winners.get(item.id)
      if (!winner) return item
      if (hasExplicitVersionPreference(item)) {
        const cmp = compareManualVersionChoice(
          { toggleMusicInfo: winner.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(winner) },
          { toggleMusicInfo: item.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(item) },
        )
        if (cmp <= 0) return item
      }
      return applyVersionPreferenceFrom(item, winner)
    })
  }

  mergedListData.defaultList = applyToList(mergedListData.defaultList)
  mergedListData.loveList = applyToList(mergedListData.loveList)
  for (const list of mergedListData.userList) {
    list.list = applyToList(list.list)
  }
}
