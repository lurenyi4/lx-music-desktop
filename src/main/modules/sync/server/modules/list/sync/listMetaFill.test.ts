import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Store } from '@main/utils/store'
import { mergeManualVersionPrefsPayload, resolveRemoteVersionUpdate } from '@common/utils/musicVersion'
import { fillMetaField, fillUserListMeta, mergeListDataFromSnapshot, propagateCrossListManualVersions } from './listMetaFill'

const buildList = (meta: { cover?: string | null, desc?: string | null, author?: string | null }): LX.List.UserListInfo => ({
  id: 'kg_abc123',
  name: '我的歌单',
  source: 'kg',
  sourceListId: 'abc123',
  locationUpdateTime: 1700000000,
  ...meta,
})

const buildSong = (
  id: string,
  extraMeta: Partial<LX.Music.MusicInfoMeta_online> = {},
  overrides: Partial<LX.Music.MusicInfo_online_common> = {},
): LX.Music.MusicInfoOnline => {
  const song: LX.Music.MusicInfo_online_common = {
    id,
    name: `Song-${id}`,
    singer: 'Artist',
    source: 'kw',
    interval: '03:30',
    meta: {
      songId: id,
      albumName: 'Album',
      qualitys: [{ type: '128k', size: '3M' }],
      _qualitys: { '128k': { size: '3M' } },
      ...extraMeta,
    },
    ...overrides,
  }
  return song
}

describe('fillMetaField - 单字段空值保留', () => {
  it('source 非空时保留 source', () => {
    expect(fillMetaField('https://img/cover.jpg', 'https://img/local.jpg')).toBe('https://img/cover.jpg')
  })

  it('source 为 null/undefined/空串时回退 target', () => {
    expect(fillMetaField(null, 'https://img/local.jpg')).toBe('https://img/local.jpg')
    expect(fillMetaField(undefined, 'https://img/local.jpg')).toBe('https://img/local.jpg')
    expect(fillMetaField('', 'https://img/local.jpg')).toBe('https://img/local.jpg')
  })

  it('两侧都为空时得到 null', () => {
    expect(fillMetaField(null, undefined)).toBeNull()
    expect(fillMetaField('', '')).toBe('')
  })
})

describe('fillUserListMeta - 首次同步保留本地列表元数据', () => {
  it('来源侧空字段从目标侧填充', () => {
    const source = buildList({ cover: null, desc: undefined, author: '' })
    const target = buildList({ cover: 'https://img/cover.jpg', desc: '本地简介', author: '本地作者' })

    fillUserListMeta(source, target)

    expect(source.cover).toBe('https://img/cover.jpg')
    expect(source.desc).toBe('本地简介')
    expect(source.author).toBe('本地作者')
  })

  it('来源侧非空字段不被目标侧覆盖', () => {
    const source = buildList({ cover: 'https://img/remote.jpg', desc: '远端简介', author: '远端作者' })
    const target = buildList({ cover: 'https://img/local.jpg', desc: '本地简介', author: '本地作者' })

    fillUserListMeta(source, target)

    expect(source.cover).toBe('https://img/remote.jpg')
    expect(source.desc).toBe('远端简介')
    expect(source.author).toBe('远端作者')
  })
})

describe('mergeListDataFromSnapshot - 三向合并手动换源偏好', () => {
  it('本地与快照一致时保留远端断连期间新增的手动换源', () => {
    const targetB = buildSong('b')
    const snapshot = [buildSong('a')]
    const local = [buildSong('a')]
    const remote = [buildSong('a', { toggleMusicInfo: targetB, manualVersionPinned: true, manualVersionUpdatedAt: 200 })]

    const merged = mergeListDataFromSnapshot(local, remote, snapshot, 'bottom')
    expect(merged).toHaveLength(1)
    expect(merged[0].meta.toggleMusicInfo?.id).toBe('b')
    expect(merged[0].meta.manualVersionPinned).toBe(true)
    expect(merged[0].meta.manualVersionUpdatedAt).toBe(200)
  })

  it('区分旧客户端缺字段与远端显式恢复原版', () => {
    const targetB = buildSong('b')
    const snapshot = [buildSong('a', { toggleMusicInfo: targetB, manualVersionPinned: true, manualVersionUpdatedAt: 100 })]
    const local = [buildSong('a', { toggleMusicInfo: targetB, manualVersionPinned: true, manualVersionUpdatedAt: 100 })]

    // 远端缺字段（旧客户端在线刷新丢失字段），但更新了基础时长：保留本地 B，同时接受基础字段更新
    const remoteMissingFields = [buildSong('a', {}, { interval: '04:00' })]
    const mergedMissing = mergeListDataFromSnapshot(local, remoteMissingFields, snapshot, 'bottom')
    expect(mergedMissing[0].interval).toBe('04:00')
    expect(mergedMissing[0].meta.toggleMusicInfo?.id).toBe('b')
    expect(mergedMissing[0].meta.manualVersionPinned).toBe(true)

    // 远端显式恢复原版（manualVersionPinned: true, toggleMusicInfo: null）：正确恢复原版
    const remoteExplicitRestore = [buildSong('a', { toggleMusicInfo: null, manualVersionPinned: true, manualVersionUpdatedAt: 250 })]
    const mergedRestore = mergeListDataFromSnapshot(local, remoteExplicitRestore, snapshot, 'bottom')
    expect(mergedRestore[0].meta.toggleMusicInfo).toBeNull()
    expect(mergedRestore[0].meta.manualVersionPinned).toBe(true)
    expect(mergedRestore[0].meta.manualVersionUpdatedAt).toBe(250)
  })

  it('双端同毫秒冲突按确定性比较器收敛（交换同步发起方结果完全一致）', () => {
    const targetB = buildSong('b')
    const targetC = buildSong('c')
    const snapshot = [buildSong('a')]
    const side1 = [buildSong('a', { toggleMusicInfo: targetB, manualVersionPinned: true, manualVersionUpdatedAt: 500 })]
    const side2 = [buildSong('a', { toggleMusicInfo: targetC, manualVersionPinned: true, manualVersionUpdatedAt: 500 })]

    const merged12 = mergeListDataFromSnapshot(side1, side2, snapshot, 'bottom')
    const merged21 = mergeListDataFromSnapshot(side2, side1, snapshot, 'bottom')
    expect(merged12[0].meta.toggleMusicInfo?.id).toBe('c')
    expect(merged21[0].meta.toggleMusicInfo?.id).toBe('c')
    expect(merged12[0].meta.manualVersionUpdatedAt).toBe(500)
    expect(merged21[0].meta.manualVersionUpdatedAt).toBe(500)
  })

  it('旧基线客户端恢复原版沿用旧时间戳 T1 时，三向合并与实时远端更新均推进时间戳使恢复生效', () => {
    const targetB = buildSong('b')
    const snapshot = [buildSong('a', { toggleMusicInfo: targetB, manualVersionPinned: true, manualVersionUpdatedAt: 1000 })]
    const local = [buildSong('a', { toggleMusicInfo: targetB, manualVersionPinned: true, manualVersionUpdatedAt: 1000 })]
    // 旧客户端展开 ...original.meta 恢复原版：保留了 manualVersionUpdatedAt: 1000
    const oldClientRestore = buildSong('a', { toggleMusicInfo: null, manualVersionPinned: true, manualVersionUpdatedAt: 1000 })

    const merged = mergeListDataFromSnapshot(local, [oldClientRestore], snapshot, 'bottom')
    expect(merged[0].meta.toggleMusicInfo).toBeNull()
    expect(merged[0].meta.manualVersionPinned).toBe(true)
    expect(merged[0].meta.manualVersionUpdatedAt!).toBeGreaterThan(1000)

    const liveResolved = resolveRemoteVersionUpdate(oldClientRestore, local[0])
    expect(liveResolved.meta.toggleMusicInfo).toBeNull()
    expect(liveResolved.meta.manualVersionPinned).toBe(true)
    expect(liveResolved.meta.manualVersionUpdatedAt).toBe(1001)
  })

  it('断连期间一端从歌单 X 删除歌曲、另一端在歌单 X 换源，同曲仍存在于歌单 Y 时，合并后 X 保持删除且 Y 两端收敛到新版本', () => {
    const targetB = buildSong('b')
    const baseA = buildSong('a')
    const switchedA = buildSong('a', { toggleMusicInfo: targetB, manualVersionPinned: true, manualVersionUpdatedAt: 900 })
    const makeUserList = (id: string, list: LX.Music.MusicInfo[]): LX.List.UserListInfoFull => ({
      id,
      name: id,
      locationUpdateTime: 1,
      list,
    })

    const snapshot: LX.Sync.List.ListData = {
      defaultList: [],
      loveList: [],
      userList: [makeUserList('list_x', [baseA]), makeUserList('list_y', [baseA])],
    }
    const local: LX.Sync.List.ListData = {
      defaultList: [],
      loveList: [],
      userList: [makeUserList('list_x', []), makeUserList('list_y', [baseA])],
    }
    const remote: LX.Sync.List.ListData = {
      defaultList: [],
      loveList: [],
      userList: [makeUserList('list_x', [switchedA]), makeUserList('list_y', [baseA])],
    }
    const merged: LX.Sync.List.ListData = {
      defaultList: [],
      loveList: [],
      userList: [
        makeUserList('list_x', mergeListDataFromSnapshot(local.userList[0].list, remote.userList[0].list, snapshot.userList[0].list, 'bottom')),
        makeUserList('list_y', mergeListDataFromSnapshot(local.userList[1].list, remote.userList[1].list, snapshot.userList[1].list, 'bottom')),
      ],
    }

    propagateCrossListManualVersions(local, remote, snapshot, merged)
    expect(merged.userList[0].list).toHaveLength(0)
    expect(merged.userList[1].list).toHaveLength(1)
    expect(merged.userList[1].list[0].meta.toggleMusicInfo?.id).toBe('b')
    expect(merged.userList[1].list[0].meta.manualVersionUpdatedAt).toBe(900)

    const { payload, changed } = mergeManualVersionPrefsPayload(undefined, merged.userList[1].list)
    expect(changed).toBe(true)
    expect(payload.records.a.toggleMusicInfo?.id).toBe('b')
    expect(payload.records.a.updatedAt).toBe(900)
  })
})

describe('Main Store.set atomicity on write/rename failure', () => {
  it('does not pollute in-memory store or persist failed value on subsequent playInfo save', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-store-atomic-'))
    try {
      const storePath = path.join(tmpDir, 'data.json')
      const store = new Store(storePath, true)
      store.set('manualVersionPrefs', { version: 1, records: { a: { toggleMusicInfo: null, updatedAt: 100 } } })

      const origRename = fs.renameSync
      let failOnce = true
      const spy = vi.spyOn(fs, 'renameSync').mockImplementation((oldPath, newPath) => {
        if (failOnce) {
          failOnce = false
          throw new Error('simulated rename EACCES')
        }
        origRename(oldPath, newPath)
      })
      try {
        expect(() => {
          store.set('manualVersionPrefs', { version: 1, records: { a: { toggleMusicInfo: buildSong('b'), updatedAt: 200 } } })
        }).toThrow('simulated rename EACCES')

        // Subsequent unrelated save must NOT smuggle the failed manualVersionPrefs onto disk.
        store.set('playInfo', { listId: 'default', index: 0, time: 12, maxTime: 200 })

        expect(store.get<any>('manualVersionPrefs').records.a.updatedAt).toBe(100)
        const reloaded = new Store(storePath, false)
        expect(reloaded.get<any>('manualVersionPrefs').records.a.updatedAt).toBe(100)
        expect(reloaded.get<any>('playInfo').time).toBe(12)
      } finally {
        spy.mockRestore()
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
