import { beforeEach, expect, it, vi } from 'vitest'
import useMusicToggle from './useMusicToggle'
import { updateListMusics } from '@renderer/store/list/action'
import { restartSelectedVersion } from '@renderer/core/player'
import { playMusicInfo } from '@renderer/store/player/state'
import { resetManualVersionPrefs, getPreferredMusicInfo } from '@renderer/core/music/version'
const ipcMocks = vi.hoisted(() => ({
  load: vi.fn(async(): Promise<unknown> => null),
  save: vi.fn(async(_payload: unknown) => {}),
}))
vi.mock('@renderer/utils/ipc', () => ({
  getManualVersionPrefs: ipcMocks.load,
  saveManualVersionPrefs: ipcMocks.save,
}))
vi.mock('@renderer/store/list/action', () => ({ updateListMusics: vi.fn(async() => {}) }))
vi.mock('@renderer/core/player', () => ({ restartSelectedVersion: vi.fn() }))
vi.mock('@renderer/store/player/state', () => ({ playMusicInfo: { musicInfo: null, listId: 'love' } }))
const song = (id: string): LX.Music.MusicInfoOnline => ({ id, name: id, singer: 'Artist', source: 'kw', interval: null, meta: { songId: id, albumName: '', qualitys: [], _qualitys: {} } })
beforeEach(() => {
  vi.clearAllMocks()
  resetManualVersionPrefs()
  ipcMocks.load.mockResolvedValue(null)
  ipcMocks.save.mockResolvedValue(undefined)
})
it('manual choice updates metadata in place without replacing or removing collection identities', async() => {
  const original = song('original')
  const selected = song('selected')
  selected.meta.toggleMusicInfo = song('stale')
  selected.meta.manualVersionPinned = true
  playMusicInfo.musicInfo = original
  const list = { value: [original, selected] }
  const hook = useMusicToggle({ listId: 'love' }, list)
  hook.handleShowMusicToggleModal(0)
  await hook.toggleSource(selected)
  const update = vi.mocked(updateListMusics).mock.calls[0][0][0]
  expect(update.id).toBe('love')
  expect(update.musicInfo.id).toBe(original.id)
  expect(update.musicInfo.meta.manualVersionPinned).toBe(true)
  expect(typeof update.musicInfo.meta.manualVersionUpdatedAt).toBe('number')
  expect(update.musicInfo.meta.toggleMusicInfo?.id).toBe(selected.id)
  expect(update.musicInfo.meta.toggleMusicInfo?.meta.toggleMusicInfo).toBeUndefined()
  expect(list.value).toEqual([original, selected])
  expect(ipcMocks.save).toHaveBeenCalledOnce()
  expect(getPreferredMusicInfo(song('original')).id).toBe('selected')
  expect(restartSelectedVersion).toHaveBeenCalledWith('love', update.musicInfo)
})
it('a song removed while the chooser is open is not added back', async() => {
  const list = { value: [song('removed')] }
  const hook = useMusicToggle({ listId: 'love' }, list)
  hook.handleShowMusicToggleModal(0)
  list.value.splice(0)
  await hook.toggleSource(song('selected'))
  expect(updateListMusics).not.toHaveBeenCalled()
  expect(ipcMocks.save).not.toHaveBeenCalled()
})

it('preview B then confirm must restore the original collection identity A', async() => {
  const original = song('a')
  const selected = song('b')
  Object.assign(playMusicInfo, { musicInfo: original, listId: 'love', isTempPlay: false })
  const hook = useMusicToggle({ listId: 'love' }, { value: [original] })
  hook.handleShowMusicToggleModal(0)
  // This event precedes the modal's real preview playNext call.
  hook.handlePreviewVersion(selected)
  Object.assign(playMusicInfo, { musicInfo: selected, listId: 'playLater', isTempPlay: true })
  await hook.toggleSource(selected)
  expect(restartSelectedVersion).toHaveBeenCalledWith('love', expect.objectContaining({ id: 'a' }), { musicInfo: selected, isTempPlay: false })
})

it('updateListMusics 失败时回滚全局偏好、保留弹窗便于重试且不触发 restartSelectedVersion', async() => {
  const original = song('a')
  const selected = song('b')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(updateListMusics).mockRejectedValueOnce(new Error('db write failed'))
  const hook = useMusicToggle({ listId: 'love' }, { value: [original] })
  hook.handleShowMusicToggleModal(0)
  hook.isShowMusicToggleModal.value = true
  await expect(hook.toggleSource(selected)).resolves.toBeUndefined()
  expect(hook.isShowMusicToggleModal.value).toBe(true)
  expect(ipcMocks.save).toHaveBeenCalledTimes(2)
  expect(ipcMocks.save.mock.lastCall?.[0]).toEqual({ version: 1, records: {} })
  expect(getPreferredMusicInfo(song('a')).id).toBe('a')
  expect(restartSelectedVersion).not.toHaveBeenCalled()
  warn.mockRestore()
})

it('全局偏好落盘失败时不触碰 SQLite、保留弹窗可重试且不污染内存全局偏好', async() => {
  const original = song('fail_save')
  const selected = song('b')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  ipcMocks.save.mockRejectedValueOnce(new Error('disk full'))
  const hook = useMusicToggle({ listId: 'love' }, { value: [original] })
  hook.handleShowMusicToggleModal(0)
  hook.isShowMusicToggleModal.value = true
  await expect(hook.toggleSource(selected)).resolves.toBeUndefined()
  expect(hook.isShowMusicToggleModal.value).toBe(true)
  expect(updateListMusics).not.toHaveBeenCalled()
  expect(getPreferredMusicInfo(song('fail_save')).id).toBe('fail_save')
  expect(restartSelectedVersion).not.toHaveBeenCalled()
  warn.mockRestore()
})
