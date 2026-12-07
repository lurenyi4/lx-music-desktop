import { EventEmitter } from 'events'
import { DATA_KEYS, STORE_NAMES } from '@common/constants'
import { mergeManualVersionPrefsPayload, resolveRemoteVersionUpdate } from '@common/utils/musicVersion'
import getStore from '@main/utils/store'
// import {
//   // getAllUserList as getAllUserListByDB,
//   createUserLists,
//   removeUserLists,
//   updateUserLists,
//   updateUserListsPosition,
//   musicsAdd,
//   musicsMove,
//   musicsRemove,
//   musicsUpdate,
//   musicsClear,
//   musicsPositionUpdate,
//   musicOverwrite,
// } from '@main/workers/dbService/modules/list'

// 兼容v2.3.0之前版本插入数字类型的ID导致其意外在末尾追加 .0 的问题，确保所有ID都是字符串类型
const fixListIdType = (lists: LX.List.UserListInfo[] | LX.List.UserListInfoFull[]) => {
  for (const list of lists) {
    if (typeof list.sourceListId == 'number') {
      list.sourceListId = String(list.sourceListId)
      if (typeof list.id == 'number') {
        list.id = String(list.id)
      }
    }
  }
}

const persistRemoteManualVersionPrefs = (musicInfos: readonly LX.Music.MusicInfo[]): (() => void) | null => {
  if (!musicInfos.some(item => item?.meta?.manualVersionPinned === true)) return null
  const store = getStore(STORE_NAMES.DATA)
  const prevRaw = store.get(DATA_KEYS.manualVersionPrefs)
  const { payload, changed } = mergeManualVersionPrefsPayload(prevRaw, musicInfos)
  if (!changed) return null
  store.set(DATA_KEYS.manualVersionPrefs, payload)
  return () => {
    try {
      // 仅当磁盘状态仍指向本次写入的快照时才回滚，避免覆盖在途并发提交的本地新偏好
      if (store.get(DATA_KEYS.manualVersionPrefs) === payload) {
        store.set(DATA_KEYS.manualVersionPrefs, prevRaw)
      }
    } catch (err) {
      console.warn('[ListEvent] 回滚远端换源偏好失败', err)
    }
  }
}

export class Event extends EventEmitter {
  list_changed() {
    this.emit('list_changed')
  }

  /**
   * 覆盖整个列表数据
   * @param listData 列表数据
   * @param isRemote 是否属于远程操作
   */
  async list_data_overwrite(listData: MakeOptional<LX.List.ListDataFull, 'tempList'>, isRemote: boolean = false) {
    fixListIdType(listData.userList)
    const rollbackPrefs = isRemote
      ? persistRemoteManualVersionPrefs([
        ...listData.defaultList,
        ...listData.loveList,
        ...(listData.tempList ?? []),
        ...listData.userList.flatMap(u => u.list),
      ])
      : null
    try {
      await global.lx.worker.dbService.listDataOverwrite(listData)
    } catch (err) {
      rollbackPrefs?.()
      throw err
    }
    this.emit('list_data_overwrite', listData, isRemote)
    this.list_changed()
  }

  /**
   * 批量创建列表
   * @param position 列表位置
   * @param lists 列表信息
   * @param isRemote 是否属于远程操作
   */
  async list_create(position: number, lists: LX.List.UserListInfo[], isRemote: boolean = false) {
    fixListIdType(lists)
    await global.lx.worker.dbService.createUserLists(position, lists)
    this.emit('list_create', position, lists, isRemote)
    this.list_changed()
  }

  /**
   * 批量删除列表及列表内歌曲
   * @param ids 列表ids
   * @param isRemote 是否属于远程操作
   */
  async list_remove(ids: string[], isRemote: boolean = false) {
    await global.lx.worker.dbService.removeUserLists(ids)
    this.emit('list_remove', ids, isRemote)
    this.list_changed()
  }

  /**
   * 批量更新列表信息
   * @param lists 列表信息
   * @param isRemote 是否属于远程操作
   */
  async list_update(lists: LX.List.UserListInfo[], isRemote: boolean = false) {
    await global.lx.worker.dbService.updateUserLists(lists)
    this.emit('list_update', lists, isRemote)
    this.list_changed()
  }

  /**
   * 批量更新列表位置
   * @param position 列表位置
   * @param ids 列表ids
   * @param isRemote 是否属于远程操作
   */
  async list_update_position(position: number, ids: string[], isRemote: boolean = false) {
    await global.lx.worker.dbService.updateUserListsPosition(position, ids)
    this.emit('list_update_position', position, ids, isRemote)
    this.list_changed()
  }

  /**
   * 覆盖列表内歌曲
   * @param listId 列表id
   * @param musicInfos 音乐信息
   * @param isRemote 是否属于远程操作
   */
  async list_music_overwrite(listId: string, musicInfos: LX.Music.MusicInfo[], isRemote: boolean = false, preserveVersionPreference: boolean = false) {
    const rollbackPrefs = isRemote ? persistRemoteManualVersionPrefs(musicInfos) : null
    let effectiveMusicInfos: LX.Music.MusicInfo[]
    try {
      effectiveMusicInfos = await global.lx.worker.dbService.musicOverwrite(listId, musicInfos, preserveVersionPreference)
    } catch (err) {
      rollbackPrefs?.()
      throw err
    }
    this.emit('list_music_overwrite', listId, effectiveMusicInfos, isRemote, preserveVersionPreference)
    this.list_changed()
  }

  /**
   * 批量添加歌曲到列表
   * @param listId 列表id
   * @param musicInfos 添加的歌曲信息
   * @param addMusicLocationType 添加在到列表的位置
   * @param isRemote 是否属于远程操作
   */
  async list_music_add(listId: string, musicInfos: LX.Music.MusicInfo[], addMusicLocationType: LX.AddMusicLocationType, isRemote: boolean = false) {
    const rollbackPrefs = isRemote ? persistRemoteManualVersionPrefs(musicInfos) : null
    try {
      await global.lx.worker.dbService.musicsAdd(listId, musicInfos, addMusicLocationType)
    } catch (err) {
      rollbackPrefs?.()
      throw err
    }
    this.emit('list_music_add', listId, musicInfos, addMusicLocationType, isRemote)
    this.list_changed()
  }

  /**
   * 批量移动歌曲
   * @param fromId 源列表id
   * @param toId 目标列表id
   * @param musicInfos 移动的歌曲信息
   * @param addMusicLocationType 添加在到列表的位置
   * @param isRemote 是否属于远程操作
   */
  async list_music_move(fromId: string, toId: string, musicInfos: LX.Music.MusicInfo[], addMusicLocationType: LX.AddMusicLocationType, isRemote: boolean = false) {
    const rollbackPrefs = isRemote ? persistRemoteManualVersionPrefs(musicInfos) : null
    try {
      await global.lx.worker.dbService.musicsMove(fromId, toId, musicInfos, addMusicLocationType)
    } catch (err) {
      rollbackPrefs?.()
      throw err
    }
    this.emit('list_music_move', fromId, toId, musicInfos, addMusicLocationType, isRemote)
    this.list_changed()
  }

  /**
   * 批量移除歌曲
   * @param listId
   * @param listId 列表Id
   * @param ids 要删除歌曲的id
   * @param isRemote 是否属于远程操作
   */
  async list_music_remove(listId: string, ids: string[], isRemote: boolean = false) {
    await global.lx.worker.dbService.musicsRemove(listId, ids)
    this.emit('list_music_remove', listId, ids, isRemote)
    this.list_changed()
  }

  /**
   * 批量更新歌曲信息
   * @param musicInfos 歌曲&列表信息
   * @param isRemote 是否属于远程操作
   */
  async list_music_update(musicInfos: LX.List.ListActionMusicUpdate, isRemote: boolean = false): Promise<LX.List.ListActionMusicUpdate> {
    let payloadToWrite = musicInfos
    let rollbackPrefs: (() => void) | null = null
    if (isRemote && musicInfos.some(item => item.musicInfo.meta?.manualVersionPinned === true)) {
      const existingRows = await global.lx.worker.dbService.getMusicInfosByListAndIds(
        musicInfos.map(({ id, musicInfo }) => ({ listId: id, musicInfoId: musicInfo.id })),
      )
      const resolved: LX.List.ListActionMusicUpdate = []
      for (let i = 0; i < musicInfos.length; i++) {
        const { id, musicInfo } = musicInfos[i]
        const existing = existingRows[i]
        if (!existing) continue
        resolved.push({
          id,
          musicInfo: resolveRemoteVersionUpdate(musicInfo, existing),
        })
      }
      payloadToWrite = resolved
      rollbackPrefs = persistRemoteManualVersionPrefs(resolved.map(item => item.musicInfo))
    }
    let effectiveMusicInfos: LX.List.ListActionMusicUpdate
    try {
      effectiveMusicInfos = await global.lx.worker.dbService.musicsUpdate(payloadToWrite, isRemote)
    } catch (err) {
      rollbackPrefs?.()
      throw err
    }
    if (effectiveMusicInfos.length) {
      this.emit('list_music_update', effectiveMusicInfos, isRemote)
      this.list_changed()
    }
    return effectiveMusicInfos
  }

  /**
   * 清空列表内的歌曲
   * @param ids 列表Id
   * @param isRemote 是否属于远程操作
   */
  async list_music_clear(ids: string[], isRemote: boolean = false) {
    await global.lx.worker.dbService.musicsClear(ids)
    this.emit('list_music_clear', ids, isRemote)
    this.list_changed()
  }

  /**
   * 批量更新歌曲位置
   * @param listId 列表ID
   * @param position 新位置
   * @param ids 歌曲id
   * @param isRemote 是否属于远程操作
   */
  async list_music_update_position(listId: string, position: number, ids: string[], isRemote: boolean = false) {
    await global.lx.worker.dbService.musicsPositionUpdate(listId, position, ids)
    this.emit('list_music_update_position', listId, position, ids, isRemote)
    this.list_changed()
  }
}


type EventMethods = Omit<EventType, keyof EventEmitter>
type EventListener<K extends keyof EventMethods> = (...args: Parameters<EventMethods[K]>) => void | Promise<void>
declare class EventType extends Event {
  on<K extends keyof EventMethods>(event: K, listener: EventListener<K>): this
  once<K extends keyof EventMethods>(event: K, listener: EventListener<K>): this
  off<K extends keyof EventMethods>(event: K, listener: EventListener<K>): this
}
export type Type = Omit<EventType, keyof Omit<EventEmitter, 'on' | 'off' | 'once'>>
