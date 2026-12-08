import fs from 'node:fs'
import path from 'node:path'
import { computed } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_MANUAL_VERSION_TS,
  compareManualVersionChoice,
  decodeManualVersionRecord,
  mergeVersionPreferenceItem,
  mergeVersionPreferences,
  stripDownloadBinding,
} from '@common/utils/musicVersion'
import {
  createManualVersion,
  createOriginalPreviewVersion,
  exportManualVersionPrefsSnapshot,
  getDownloadBoundMusicInfo,
  getPreferredMusicInfo,
  getVersionPreference,
  hydrateManualVersionPrefs,
  isOriginalPreviewVersion,
  resetManualVersionPrefs,
  setManualVersionPreference,
  type ManualVersionPrefsPayload,
} from './version'
import { createManualVersionStore } from './manualVersionStore'
import { getLyricInfo as getOnlineLyricInfo, getVersionMusicUrl } from './online'
import { getLyricInfo as getDownloadLyricInfo, getPicUrl as getDownloadPicUrl } from './download'
import { getLyricInfo as getUnifiedLyricInfo } from './index'
import { canDirectDownload, canPlayMusicInfo } from './sourceCapabilities'
import { createDownloadInfo } from '@renderer/worker/download/utils'
import { verifyYtmPlaybackSupport } from '@renderer/core/recommend/ytmBridge'

const mocks = vi.hoisted(() => {
  const initialQualities: Record<string, LX.Quality[]> = { kw: ['128k', '320k'], wy: ['128k', '320k'], ytm: ['128k', '320k'] }
  return {
    getMusicUrlInfo: vi.fn(async(): Promise<any> => null),
    saveMusicUrl: vi.fn(async() => {}),
    saveLyric: vi.fn(async(_info?: any, _lrc?: any) => {}),
    handleGetOnlineMusicUrl: vi.fn(),
    handleGetOnlineLyricInfo: vi.fn(),
    getCachedLyricInfo: vi.fn(async(_info?: any): Promise<any> => null),
    isDomesticSourceServable: vi.fn(() => true),
    getDownloadFilePath: vi.fn(async(): Promise<string | null> => null),
    handleGetOnlinePicUrl: vi.fn(async() => ({ url: 'https://img/online.jpg', musicInfo: null, isFromCache: false })),
    qualityList: { value: initialQualities },
    appSetting: {
      'player.playQuality': '128k' as LX.Quality,
      'common.apiSource': 'primary',
      'common.apiSourceBackups': [] as string[],
    },
  }
})

vi.mock('@renderer/utils/message', () => ({ requestMsg: { cancelRequest: 'cancelled' } }))
vi.mock('@renderer/utils/ipc', () => ({
  getMusicUrlInfo: mocks.getMusicUrlInfo,
  saveMusicUrl: mocks.saveMusicUrl,
  saveLyric: mocks.saveLyric,
  getManualVersionPrefs: vi.fn(async() => null),
  saveManualVersionPrefs: vi.fn(async() => {}),
}))
vi.mock('@renderer/store', () => ({
  qualityList: mocks.qualityList,
  userApi: { apis: {}, qualityLists: {} },
}))
vi.mock('@renderer/store/setting', () => ({
  appSetting: mocks.appSetting,
}))
vi.mock('@renderer/utils/music', () => ({
  getDownloadFilePath: mocks.getDownloadFilePath,
}))
vi.mock('@renderer/store/download/utils', () => ({
  buildSavePath: () => '/tmp/saved',
}))
vi.mock('./utils', () => ({
  getPlayQuality: () => '128k',
  handleGetOnlineMusicUrl: mocks.handleGetOnlineMusicUrl,
  handleGetOnlinePicUrl: mocks.handleGetOnlinePicUrl,
  handleGetOnlineLyricInfo: mocks.handleGetOnlineLyricInfo,
  getCachedLyricInfo: mocks.getCachedLyricInfo,
  buildLyricInfo: (info: LX.Player.LyricInfo) => ({
    lyric: info.lyric ?? '',
    tlyric: info.tlyric ?? '',
    rlyric: info.rlyric ?? '',
    lxlyric: info.lxlyric ?? '',
    rawlrcInfo: info.rawlrcInfo ?? { lyric: info.lyric ?? '' },
  }),
  isDomesticSourceServable: mocks.isDomesticSourceServable,
}))

const makeSong = (
  id: string,
  source: LX.OnlineSource = 'kw',
  overrides: Partial<Omit<LX.Music.MusicInfoBase<LX.OnlineSource>, 'source' | 'meta'>> = {},
  extraMeta: Partial<LX.Music.MusicInfoMeta_online> = {},
): LX.Music.MusicInfoOnline => {
  const baseMeta = {
    songId: id,
    albumName: `Album-${id}`,
    qualitys: [{ type: '128k' as const, size: '3.2M' }],
    _qualitys: { '128k': { size: '3.2M' } },
    ...extraMeta,
  }
  if (source === 'kg') {
    const song: LX.Music.MusicInfo_kg = {
      id,
      name: `Song-${id}`,
      singer: `Singer-${id}`,
      source: 'kg',
      interval: '03:30',
      ...overrides,
      meta: {
        ...baseMeta,
        hash: `hash_${id}`,
        qualitys: baseMeta.qualitys.map(q => ({ ...q, hash: `hash_${id}` })),
        _qualitys: { '128k': { size: '3.2M', hash: `hash_${id}` } },
      },
    }
    return song
  }
  if (source === 'tx') {
    const song: LX.Music.MusicInfo_tx = {
      id,
      name: `Song-${id}`,
      singer: `Singer-${id}`,
      source: 'tx',
      interval: '03:30',
      ...overrides,
      meta: {
        ...baseMeta,
        strMediaMid: `mid_${id}`,
      },
    }
    return song
  }
  if (source === 'mg') {
    const song: LX.Music.MusicInfo_mg = {
      id,
      name: `Song-${id}`,
      singer: `Singer-${id}`,
      source: 'mg',
      interval: '03:30',
      ...overrides,
      meta: {
        ...baseMeta,
        copyrightId: `cid_${id}`,
      },
    }
    return song
  }
  const song: LX.Music.MusicInfo_online_common = {
    id,
    name: `Song-${id}`,
    singer: `Singer-${id}`,
    source,
    interval: '03:30',
    ...overrides,
    meta: baseMeta,
  }
  return song
}

const makeLocalSong = (id: string): LX.Music.MusicInfoLocal => ({
  id,
  name: `Local-${id}`,
  singer: 'LocalArtist',
  source: 'local',
  interval: '03:00',
  meta: {
    songId: `/music/${id}.mp3`,
    albumName: 'LocalAlbum',
    filePath: `/music/${id}.mp3`,
    ext: 'mp3',
  },
})

const createSeededRng = (seed: number) => {
  let state = seed >>> 0
  return () => {
    state = (1664525 * state + 1013904223) >>> 0
    return state / 0x100000000
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  resetManualVersionPrefs()
  mocks.getMusicUrlInfo.mockResolvedValue(null)
  mocks.getCachedLyricInfo.mockResolvedValue(null)
  mocks.isDomesticSourceServable.mockReturnValue(true)
  mocks.qualityList.value = { kw: ['128k', '320k'], wy: ['128k', '320k'], ytm: ['128k', '320k'] }
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('L2 static ratchet: single source of truth for reading toggleMusicInfo', () => {
  it('forbids direct .meta.toggleMusicInfo reads in src/renderer outside explicit core/download boundaries', () => {
    const rendererRoot = path.resolve(__dirname, '../..')
    const allowedRelative = new Set([
      'core/music/version.ts',
      'worker/download/utils.ts',
    ])
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          walk(full)
          continue
        }
        if (!/\.(ts|js|vue)$/.test(entry.name)) continue
        if (/\.test\.(ts|js)$/.test(entry.name)) continue
        const rel = path.relative(rendererRoot, full).split(path.sep).join('/')
        if (allowedRelative.has(rel)) continue
        const content = fs.readFileSync(full, 'utf8')
        if (/\.meta\??\.toggleMusicInfo\b/.test(content)) {
          offenders.push(rel)
        }
      }
    }
    walk(rendererRoot)
    expect(offenders).toEqual([])
  })
})

describe('Hydration validation, clock rollback, degraded guard, and unbounded retention', () => {
  it('drops malformed records and out-of-range timestamps without harming valid records or monotonic increments', () => {
    const validB = makeSong('b', 'wy')
    hydrateManualVersionPrefs({
      version: 1,
      records: {
        valid_a: { toggleMusicInfo: validB, updatedAt: 500 },
        corrupt_meta: { toggleMusicInfo: { id: 'x', name: 'X', singer: 'S', source: 'kw', meta: {} }, updatedAt: 600 },
        corrupt_local: { toggleMusicInfo: makeLocalSong('loc'), updatedAt: 601 },
        corrupt_self: { toggleMusicInfo: makeSong('corrupt_self'), updatedAt: 602 },
        corrupt_ts_huge: { toggleMusicInfo: validB, updatedAt: Number.MAX_SAFE_INTEGER },
        corrupt_ts_over: { toggleMusicInfo: validB, updatedAt: MAX_MANUAL_VERSION_TS + 1 },
        corrupt_ts_neg: { toggleMusicInfo: validB, updatedAt: -10 },
        corrupt_ts_nan: { toggleMusicInfo: validB, updatedAt: Number.NaN },
      },
    })

    expect(getPreferredMusicInfo(makeSong('valid_a')).id).toBe('b')
    expect(getPreferredMusicInfo(makeSong('corrupt_meta')).id).toBe('corrupt_meta')
    expect(getPreferredMusicInfo(makeSong('corrupt_local')).id).toBe('corrupt_local')
    expect(getPreferredMusicInfo(makeSong('corrupt_self')).id).toBe('corrupt_self')
    expect(getPreferredMusicInfo(makeSong('corrupt_ts_huge')).id).toBe('corrupt_ts_huge')
    expect(getPreferredMusicInfo(makeSong('corrupt_ts_over')).id).toBe('corrupt_ts_over')

    const c1 = createManualVersion(makeSong('n1'), makeSong('t1'))
    const c2 = createManualVersion(makeSong('n2'), makeSong('t2'))
    expect(c2.meta.manualVersionUpdatedAt).toBeGreaterThan(c1.meta.manualVersionUpdatedAt)
    expect(c1.meta.manualVersionUpdatedAt).toBeGreaterThan(500)

    // Future manualVersionUpdatedAt present only in SQLite row (absent from data.json) must still be superseded
    const futureTs = Date.now() + 86_400_000
    const rowWithFutureTs = makeSong('future_db_song', 'kw', {}, {
      toggleMusicInfo: validB,
      manualVersionPinned: true,
      manualVersionUpdatedAt: futureTs,
    })
    const nextChoice = createManualVersion(rowWithFutureTs, makeSong('target_c', 'wy'))
    expect(nextChoice.meta.manualVersionUpdatedAt).toBeGreaterThan(futureTs)
    expect(mergeVersionPreferenceItem(nextChoice, rowWithFutureTs).meta.toggleMusicInfo?.id).toBe('target_c')
  })

  it('confirmManualVersion writes JSON before SQLite and rolls back JSON when SQLite fails or target row was deleted', async() => {
    let disk: ManualVersionPrefsPayload | null = null
    const saveMock = vi.fn(async(payload: ManualVersionPrefsPayload) => {
      disk = structuredClone(payload)
    })
    const store = createManualVersionStore({
      load: async() => (disk ? structuredClone(disk) : null),
      save: saveMock,
    })
    const original = makeSong('atomic_a', 'kw')
    const targetB = makeSong('atomic_b', 'wy')

    // 1. JSON save fails -> updateList must NOT be called at all
    saveMock.mockRejectedValueOnce(new Error('EACCES'))
    const updateList = vi.fn(async(items: LX.List.ListActionMusicUpdate) => items)
    await expect(store.confirmManualVersion('love', original, targetB, updateList)).rejects.toThrow('EACCES')
    expect(updateList).not.toHaveBeenCalled()
    expect(disk).toBeNull()
    expect(getPreferredMusicInfo(original).id).toBe('atomic_a')

    // Corrupt remote row with higher timestamp (missing _qualitys) must NOT win in SQLite merge or row-level resolution
    const validTarget = makeSong('good_b', 'wy')
    const validPinned = createManualVersion(makeSong('corrupt_guard_a', 'kw'), validTarget)
    setManualVersionPreference(validPinned)
    const corruptNewerRow = makeSong('corrupt_guard_a', 'kw', {}, {
      toggleMusicInfo: { id: 'bad_x', name: 'Bad', singer: 'Bad', source: 'kw', meta: {} } as any,
      manualVersionPinned: true,
      manualVersionUpdatedAt: validPinned.meta.manualVersionUpdatedAt + 5000,
    })
    expect(mergeVersionPreferenceItem(corruptNewerRow, validPinned).meta.toggleMusicInfo?.id).toBe('good_b')
    expect(getPreferredMusicInfo(corruptNewerRow).id).toBe('good_b')

    // When disk already contains Main-persisted synced preference, 2nd renderer save failure still refreshes live memory
    const remoteSong = makeSong('sync_mem_a', 'kw')
    const remoteTarget = makeSong('sync_mem_b', 'wy')
    const remoteConfirmed = createManualVersion(remoteSong, remoteTarget)
    let syncedDisk: ManualVersionPrefsPayload = {
      version: 1,
      records: {
        sync_mem_a: {
          toggleMusicInfo: remoteTarget,
          updatedAt: remoteConfirmed.meta.manualVersionUpdatedAt,
        },
      },
    }
    const syncSaveFail = vi.fn(async() => { throw new Error('secondary save failed') })
    const syncStore = createManualVersionStore({
      load: async() => structuredClone(syncedDisk),
      save: syncSaveFail,
    })
    // Hydrate before remote record arrived, then simulate Main writing disk before broadcasting to renderer
    syncedDisk = { version: 1, records: {} }
    await syncStore.initManualVersionPrefs()
    syncedDisk = {
      version: 1,
      records: {
        sync_mem_a: {
          toggleMusicInfo: remoteTarget,
          updatedAt: remoteConfirmed.meta.manualVersionUpdatedAt,
        },
      },
    }
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await syncStore.reconcileSyncedManualVersions([remoteConfirmed])
    expect(getPreferredMusicInfo(makeSong('sync_mem_a', 'kw')).id).toBe('sync_mem_b')
    warnSpy.mockRestore()
  })

  it('clock rollback + confirmation while hydration is pending awaits hydration so new choice strictly wins', async() => {
    const b = makeSong('b', 'wy')
    const c = makeSong('c', 'tx')
    let disk: ManualVersionPrefsPayload = {
      version: 1,
      records: {
        a: { toggleMusicInfo: b, updatedAt: 20_000 },
      },
    }
    let resolveLoad!: (value: unknown) => void
    const store = createManualVersionStore({
      load: async() => new Promise(resolve => { resolveLoad = resolve }),
      save: async(payload) => { disk = structuredClone(payload) },
    })

    vi.spyOn(Date, 'now').mockReturnValue(100) // clock rolled back behind 20_000
    const initPromise = store.initManualVersionPrefs()
    const dbRows: LX.Music.MusicInfo[] = [makeSong('a')]
    const confirmPromise = store.confirmManualVersion('love', makeSong('a'), c, async(items) => {
      dbRows[0] = items[0].musicInfo
    })

    resolveLoad(structuredClone(disk))
    await initPromise
    const updated = await confirmPromise

    expect(updated.meta.manualVersionUpdatedAt).toBeGreaterThan(20_000)
    expect(getPreferredMusicInfo(makeSong('a')).id).toBe('c')

    // Cold restart with same disk
    resetManualVersionPrefs()
    const restarted = createManualVersionStore({
      load: async() => structuredClone(disk),
      save: async(payload) => { disk = structuredClone(payload) },
    })
    await restarted.initManualVersionPrefs()
    expect(getPreferredMusicInfo(makeSong('a')).id).toBe('c')
    expect(getPreferredMusicInfo(dbRows[0]).id).toBe('c')
  })

  it('enters degraded mode on load failure, blocks confirmation before SQLite write, and never overwrites disk', async() => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const save = vi.fn(async() => {})
    const updateList = vi.fn(async() => {})
    const store = createManualVersionStore({
      load: async() => { throw new Error('ipc read failed') },
      save,
    })

    await store.initManualVersionPrefs()
    expect(store.isDegraded()).toBe(true)
    await expect(store.confirmManualVersion('default', makeSong('a'), makeSong('b'), updateList)).rejects.toThrow(/degraded/)
    expect(updateList).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('retains all >2,000 confirmed songs across restart without evicting the first entry', async() => {
    let disk: ManualVersionPrefsPayload | null = null
    const store = createManualVersionStore({
      load: async() => (disk ? structuredClone(disk) : null),
      save: async(payload) => { disk = structuredClone(payload) },
    })
    await store.initManualVersionPrefs()

    const total = 2005
    const records: Record<string, { toggleMusicInfo: LX.Music.MusicInfoOnline, updatedAt: number }> = {}
    for (let i = 1; i <= total; i++) {
      records[`song_${i}`] = { toggleMusicInfo: makeSong(`target_${i}`, 'wy'), updatedAt: i }
    }
    disk = { version: 1, records }

    // Cold restart & confirm one more song (#2006)
    resetManualVersionPrefs()
    const restarted = createManualVersionStore({
      load: async() => structuredClone(disk),
      save: async(payload) => { disk = structuredClone(payload) },
    })
    await restarted.initManualVersionPrefs()
    await restarted.confirmManualVersion('default', makeSong('song_2006'), makeSong('target_2006', 'wy'), async() => {})

    // Second cold restart: song_1 AND song_2006 must both survive
    resetManualVersionPrefs()
    const restarted2 = createManualVersionStore({
      load: async() => structuredClone(disk),
      save: async(payload) => { disk = structuredClone(payload) },
    })
    await restarted2.initManualVersionPrefs()
    expect(Object.keys(exportManualVersionPrefsSnapshot().records)).toHaveLength(total + 1)
    expect(getPreferredMusicInfo(makeSong('song_1')).id).toBe('target_1')
    expect(getPreferredMusicInfo(makeSong('song_2006')).id).toBe('target_2006')
  })
})

describe('YTM explicit original pin & preview bypass stale domestic alias cache for audio and lyrics', () => {
  it('getVersionMusicUrl tries YTM original directly when manually pinned or previewing original, bypassing stale alias cache', async() => {
    const ytmA = makeSong('ytm_a', 'ytm')
    const wrongKw = makeSong('kw_wrong', 'kw')
    const targetWy = makeSong('wy_b', 'wy')

    // Stale alias cache maps ytm_a -> kw_wrong
    mocks.getMusicUrlInfo.mockResolvedValue({ id: 'ytm_a_128k', url: 'https://wrong.kw/audio.mp3', musicInfo: wrongKw })
    mocks.handleGetOnlineMusicUrl.mockResolvedValue({ url: 'https://ytm.direct/a.m4a', quality: '128k', musicInfo: ytmA, isFromCache: false })

    // 1. Unpinned YTM track still uses alias cache fast path (no regression)
    await expect(getVersionMusicUrl({ musicInfo: ytmA, isRefresh: false })).resolves.toBe('https://wrong.kw/audio.mp3')
    expect(mocks.handleGetOnlineMusicUrl).not.toHaveBeenCalled()

    // 2. Previewing original while globally switched to wy_b must fetch ytmA directly (allowToggleSource: false)
    setManualVersionPreference(createManualVersion(ytmA, targetWy))
    const previewOriginal = createOriginalPreviewVersion(ytmA)
    expect(isOriginalPreviewVersion(previewOriginal)).toBe(true)
    await expect(getVersionMusicUrl({ musicInfo: previewOriginal, isRefresh: false })).resolves.toBe('https://ytm.direct/a.m4a')
    expect(mocks.handleGetOnlineMusicUrl).toHaveBeenCalledWith(expect.objectContaining({ musicInfo: previewOriginal, allowToggleSource: false }))
    // Unconfirmed preview did not disturb global preference wy_b
    expect(getPreferredMusicInfo(ytmA).id).toBe('wy_b')

    // 3. Explicitly restored original also bypasses stale alias cache
    mocks.handleGetOnlineMusicUrl.mockClear()
    const restored = createManualVersion(ytmA, ytmA)
    setManualVersionPreference(restored)
    await expect(getVersionMusicUrl({ musicInfo: ytmA, isRefresh: false })).resolves.toBe('https://ytm.direct/a.m4a')
    expect(mocks.handleGetOnlineMusicUrl).toHaveBeenCalledWith(expect.objectContaining({ musicInfo: ytmA, allowToggleSource: false }))

    // 4. Direct candidate preview bypasses candidate's own global pref (A->B previewing A plays A; B->C previewing B plays B)
    mocks.handleGetOnlineMusicUrl.mockClear()
    const candA = makeSong('cand_a', 'kw')
    const candB = makeSong('cand_b', 'wy')
    const candC = makeSong('cand_c', 'tx')
    setManualVersionPreference(createManualVersion(candA, candB))
    setManualVersionPreference(createManualVersion(candB, candC))
    mocks.handleGetOnlineMusicUrl.mockImplementation(async({ musicInfo }: { musicInfo: LX.Music.MusicInfoOnline }) => ({
      url: `https://direct/${musicInfo.id}.mp3`,
      quality: '128k',
      musicInfo,
      isFromCache: false,
    }))
    await expect(getVersionMusicUrl({ musicInfo: candA, isRefresh: false, directPreview: true })).resolves.toBe('https://direct/cand_a.mp3')
    await expect(getVersionMusicUrl({ musicInfo: candB, isRefresh: false, directPreview: true })).resolves.toBe('https://direct/cand_b.mp3')

    // 5. Pinned domestic source fails while original YTM is directly playable -> tries original YTM before cross-source search
    mocks.handleGetOnlineMusicUrl.mockClear()
    const origYtm = makeSong('ytm_orig_fallback', 'ytm')
    const deadKw = makeSong('kw_dead_pin', 'kw')
    setManualVersionPreference(createManualVersion(origYtm, deadKw))
    mocks.handleGetOnlineMusicUrl.mockImplementation(async({ musicInfo }: { musicInfo: LX.Music.MusicInfoOnline }) => {
      if (musicInfo.id === 'kw_dead_pin') throw new Error('kw script disabled')
      if (musicInfo.id === 'ytm_orig_fallback') {
        return { url: 'https://ytm.direct/orig.m4a', quality: '128k', musicInfo, isFromCache: false }
      }
      throw new Error('unexpected cross-source search')
    })
    await expect(getVersionMusicUrl({ musicInfo: origYtm, isRefresh: false })).resolves.toBe('https://ytm.direct/orig.m4a')
    expect(mocks.handleGetOnlineMusicUrl).toHaveBeenNthCalledWith(1, expect.objectContaining({ musicInfo: expect.objectContaining({ id: 'kw_dead_pin' }), allowToggleSource: false }))
    expect(mocks.handleGetOnlineMusicUrl).toHaveBeenNthCalledWith(2, expect.objectContaining({ musicInfo: origYtm, allowToggleSource: false }))
  })

  it('getLyricInfo caches pinned YTM native lyric under dedicated key, rejects bridged fallback when allowToggleSource=false, and handles A->ytm_b', async() => {
    const ytmA = makeSong('ytm_lrc', 'ytm')
    setManualVersionPreference(createManualVersion(ytmA, ytmA))

    // Real key-isolated lyric cache map to verify cache hit on replay and zero duplicate writes
    const lyricCache = new Map<string, LX.Player.LyricInfo>()
    lyricCache.set('ytm_lrc', {
      lyric: '[00:01.00]Wrong bridged lyric',
      rawlrcInfo: { lyric: '[00:01.00]Wrong bridged lyric' },
    })
    mocks.getCachedLyricInfo.mockImplementation(async(info: LX.Music.MusicInfo) => lyricCache.get(info.id) ?? null)
    mocks.saveLyric.mockImplementation(async(info: LX.Music.MusicInfo, lrc: LX.Music.LyricInfo) => {
      lyricCache.set(info.id, { ...lrc, rawlrcInfo: { ...lrc } })
    })
    mocks.handleGetOnlineLyricInfo.mockResolvedValue({
      lyricInfo: { lyric: '[00:01.00]Native YTM lyric' },
      musicInfo: ytmA,
      isFromCache: false,
      isUntimedFallback: false,
    })

    // 1st play: bypasses bridged cache, fetches native YTM lyric, saves under ytm_lrc__native
    const res1 = await getOnlineLyricInfo({ musicInfo: ytmA, isRefresh: false })
    expect(res1.lyric).toBe('[00:01.00]Native YTM lyric')
    expect(mocks.handleGetOnlineLyricInfo).toHaveBeenCalledTimes(1)
    expect(mocks.saveLyric).toHaveBeenCalledTimes(1)
    expect(mocks.saveLyric).toHaveBeenCalledWith(expect.objectContaining({ id: 'ytm_lrc__native' }), expect.any(Object))

    // 2nd replay: hits native cache directly -> 0 network calls, 0 duplicate saveLyric writes
    const res2 = await getOnlineLyricInfo({ musicInfo: ytmA, isRefresh: false })
    expect(res2.lyric).toBe('[00:01.00]Native YTM lyric')
    expect(mocks.handleGetOnlineLyricInfo).toHaveBeenCalledTimes(1)
    expect(mocks.saveLyric).toHaveBeenCalledTimes(1)

    // When native cache absent & native fetch fails with allowToggleSource=false -> MUST reject (never return stale bridged cache)
    lyricCache.delete('ytm_lrc__native')
    mocks.handleGetOnlineLyricInfo.mockRejectedValueOnce(new Error('ytm native unavailable'))
    await expect(getOnlineLyricInfo({ musicInfo: ytmA, isRefresh: false, allowToggleSource: false })).rejects.toThrow('ytm native unavailable')

    // Domestic A -> ytm_b via unified getLyricInfo passes preferNativeYtm=true, bypassing ytm_b's stale bridged cache
    const domesticA = makeSong('kw_dom', 'kw')
    const ytmB = makeSong('ytm_target_b', 'ytm')
    setManualVersionPreference(createManualVersion(domesticA, ytmB))
    lyricCache.set('ytm_target_b', {
      lyric: '[00:01.00]Stale bridged for ytmB',
      rawlrcInfo: { lyric: '[00:01.00]Stale bridged for ytmB' },
    })
    mocks.handleGetOnlineLyricInfo.mockResolvedValueOnce({
      lyricInfo: { lyric: '[00:01.00]Native YTM B lyric' },
      musicInfo: ytmB,
      isFromCache: false,
      isUntimedFallback: false,
    })
    const unifiedRes = await getUnifiedLyricInfo({ musicInfo: domesticA, isRefresh: false })
    expect(unifiedRes.lyric).toBe('[00:01.00]Native YTM B lyric')

    // User-edited lyric MUST still be honored even on pinned YTM original
    mocks.handleGetOnlineLyricInfo.mockClear()
    lyricCache.set('ytm_lrc', {
      lyric: '[00:01.00]User edited lyric',
      rawlrcInfo: { lyric: '[00:01.00]Wrong bridged lyric' },
    })
    const editedRes = await getOnlineLyricInfo({ musicInfo: ytmA, isRefresh: false })
    expect(editedRes.lyric).toBe('[00:01.00]User edited lyric')
    expect(mocks.handleGetOnlineLyricInfo).not.toHaveBeenCalled()
  })

  it('download.ts resolves metadata/lyric from bound file recording when local file exists, and global pref when absent', async() => {
    const songA = makeSong('dl_a', 'kw', {}, { picUrl: 'https://img/a.jpg' })
    const songB = makeSong('dl_b', 'wy', {}, { picUrl: 'https://img/b.jpg' })
    setManualVersionPreference(createManualVersion(songA, songB))
    const dlItem = {
      id: 'dl_a_128k_mp3',
      isComplate: true,
      downloaded: 4096,
      progress: 100,
      metadata: { musicInfo: songA, fileName: 'a.mp3', filePath: '/tmp/a.mp3', ext: 'mp3', quality: '128k', url: null },
    } as unknown as LX.Download.ListItem

    // Local file exists on disk -> audio is A, so pic & lyric resolve for A (not global B)
    mocks.getDownloadFilePath.mockResolvedValue('/tmp/a.mp3')
    vi.stubGlobal('window', {
      lx: { worker: { main: { getMusicFilePic: vi.fn(async() => ''), getMusicFileLyric: vi.fn(async() => null) } } },
    })
    try {
      await expect(getDownloadPicUrl({ musicInfo: dlItem, isRefresh: false })).resolves.toBe('https://img/a.jpg')
      mocks.handleGetOnlineLyricInfo.mockResolvedValueOnce({
        lyricInfo: { lyric: '[00:01.00]Lyric A' },
        musicInfo: songA,
        isFromCache: false,
        isUntimedFallback: false,
      })
      const localLrc = await getDownloadLyricInfo({ musicInfo: dlItem, isRefresh: false })
      expect(localLrc.lyric).toBe('[00:01.00]Lyric A')
      expect(mocks.handleGetOnlineLyricInfo).toHaveBeenLastCalledWith(expect.objectContaining({ musicInfo: songA }))

      // Local file deleted -> falls back to online streaming using global pref B
      mocks.getDownloadFilePath.mockResolvedValue(null)
      await expect(getDownloadPicUrl({ musicInfo: dlItem, isRefresh: false })).resolves.toBe('https://img/b.jpg')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('Download capability, worker info creation, and radio playability with manual overrides', () => {
  it('canDirectDownload keeps local sound, honors switched online qualities, and createDownloadInfo uses effective target', () => {
    const localA = makeLocalSong('loc_1')
    const onlineB = makeSong('wy_b', 'wy', {}, { qualitys: [{ type: '320k', size: '8M' }], _qualitys: { '320k': { size: '8M' } } })
    setManualVersionPreference(createManualVersion(localA, onlineB))
    expect(canDirectDownload(localA)).toBe(false)

    // Original online A lacks qualities, switched to YTM B with 320k -> downloadable as m4a keeping A's id
    const onlineNoQuality = makeSong('tx_no_q', 'tx', {}, { qualitys: [], _qualitys: {} })
    const ytmTarget = makeSong('ytm_b', 'ytm', {}, { qualitys: [{ type: '320k', size: '7M' }], _qualitys: { '320k': { size: '7M' } } })
    expect(canDirectDownload(onlineNoQuality)).toBe(false)
    const pinned = createManualVersion(onlineNoQuality, ytmTarget)
    setManualVersionPreference(pinned)
    expect(canDirectDownload(onlineNoQuality)).toBe(true)

    const task = createDownloadInfo(pinned, '320k', '歌名 - 歌手', { ytm: ['128k', '320k'] })
    expect(task.id).toBe('tx_no_q_320k_m4a')
    expect(task.metadata.ext).toBe('m4a')
    expect(task.metadata.musicInfo.id).toBe('tx_no_q')

    // Download auto-fallback bound recording uses downloadBoundMusicInfo (never manualVersionPinned/toggleMusicInfo)
    const fallbackC = makeSong('mg_fallback_c', 'mg')
    const boundItem = makeSong('kw_orig', 'kw', {}, { downloadBoundMusicInfo: fallbackC })
    const dlTask = { id: 'dl_bound', downloaded: 100, isComplate: false, progress: 10, metadata: { musicInfo: boundItem } } as unknown as LX.Download.ListItem
    expect(getDownloadBoundMusicInfo(dlTask).id).toBe('mg_fallback_c')
    expect(getPreferredMusicInfo(boundItem).id).toBe('kw_orig')
    expect(getVersionPreference(boundItem)).toBe('original')
    const collectedClean = stripDownloadBinding(boundItem)
    expect(collectedClean.meta.downloadBoundMusicInfo).toBeUndefined()
  })

  it('canPlayMusicInfo & verifyYtmPlaybackSupport keep playback enabled when pinned source is disabled but original is playable', () => {
    const unplayableOriginal = makeSong('tx_unplayable', 'tx')
    const playableOverride = makeSong('kw_playable', 'kw')
    setManualVersionPreference(createManualVersion(unplayableOriginal, playableOverride))

    expect(canPlayMusicInfo(unplayableOriginal, source => source === 'kw')).toBe(true)
    expect(canPlayMusicInfo(unplayableOriginal, source => source === 'tx')).toBe(true)
    expect(canPlayMusicInfo(unplayableOriginal, source => source === 'wy')).toBe(false)

    const candidate = {
      id: unplayableOriginal.id,
      musicInfo: unplayableOriginal,
      alternativeMusicInfos: [makeSong('wy_alt', 'wy')],
      sources: [{ provider: 'ytm' as const, rank: 1, musicInfo: unplayableOriginal }],
    }
    const { kept, droppedForPlayback } = verifyYtmPlaybackSupport([candidate], source => source === 'kw')
    expect(droppedForPlayback).toBe(0)
    expect(kept).toHaveLength(1)
    expect(kept[0].id).toBe('tx_unplayable')
    expect(kept[0].musicInfo?.id).toBe('tx_unplayable')

    // Mirror: pinned kw disabled, original tx playable -> still kept so runtime fallback can run
    const mirror = verifyYtmPlaybackSupport([candidate], source => source === 'tx')
    expect(mirror.droppedForPlayback).toBe(0)
    expect(mirror.kept).toHaveLength(1)
  })
})

describe('L3 seeded randomized property tests: Fake data.json + Fake single-threaded DB worker', () => {
  it.each([101, 202, 303])('preserves all manual version & DB invariants across 250 interleaved operations (seed=%i)', async(seed) => {
    const rng = createSeededRng(seed)
    const songs = ['s0', 's1', 's2', 's3', 's4', 's5']
    const candidates = ['c0', 'c1', 'c2', 'c3', 'c4']

    // Fake single-threaded DB worker state
    const dbLists = new Map<string, LX.Music.MusicInfoOnline[]>([
      ['online_list', songs.map(id => makeSong(id, 'kw'))],
      ['other_list', songs.map(id => makeSong(id, 'kw'))],
    ])
    // Renderer cache may lag behind DB worker (simulates broadcast delay race!)
    let rendererCache = new Map<string, LX.Music.MusicInfoOnline[]>([
      ['online_list', structuredClone(dbLists.get('online_list')!)],
      ['other_list', structuredClone(dbLists.get('other_list')!)],
    ])

    const diskState: { value: ManualVersionPrefsPayload | null } = { value: null }
    let failNextSave = false
    const makeStore = () => createManualVersionStore({
      load: async() => (diskState.value ? structuredClone(diskState.value) : null),
      save: async(payload) => {
        if (failNextSave) {
          failNextSave = false
          throw new Error('injected save failure')
        }
        diskState.value = structuredClone(payload)
      },
    })
    let store = makeStore()
    await store.initManualVersionPrefs()

    // Reference oracle tracks the latest durably confirmed global preference per song id and per-list DB rows
    const oracleGlobal = new Map<string, { targetId: string | null, updatedAt: number }>()
    const oracleOnlineDb = new Map<string, { targetId: string | null, updatedAt: number }>()

    const dbUpdate = async(items: LX.List.ListActionMusicUpdate, delayBroadcast = false): Promise<LX.List.ListActionMusicUpdate> => {
      const effective: LX.List.ListActionMusicUpdate = []
      for (const { id, musicInfo } of items) {
        const rows = dbLists.get(id)!
        const idx = rows.findIndex(r => r.id === musicInfo.id)
        if (idx < 0) continue
        const merged = mergeVersionPreferenceItem(musicInfo, rows[idx]) as LX.Music.MusicInfoOnline
        rows[idx] = structuredClone(merged)
        effective.push({ id, musicInfo: merged })
      }
      if (!delayBroadcast) {
        for (const { id, musicInfo } of effective) {
          const rows = rendererCache.get(id)!
          const idx = rows.findIndex(r => r.id === musicInfo.id)
          if (idx >= 0) rows[idx] = structuredClone(musicInfo as LX.Music.MusicInfoOnline)
        }
      }
      return effective
    }

    const dbOverwrite = (listId: string, incoming: LX.Music.MusicInfoOnline[], preserveVersionPreference: boolean) => {
      const existing = dbLists.get(listId)!
      const effective = preserveVersionPreference ? mergeVersionPreferences(incoming, existing) : incoming
      dbLists.set(listId, structuredClone(effective))
      rendererCache.set(listId, structuredClone(effective))
    }

    for (let step = 0; step < 250; step++) {
      const op = Math.floor(rng() * 10)
      const songId = songs[Math.floor(rng() * songs.length)]
      const candId = candidates[Math.floor(rng() * candidates.length)]
      const listId = rng() < 0.5 ? 'online_list' : 'other_list'

      if (op === 0 || op === 1) {
        // Confirm manual switch (sometimes with delayed broadcast)
        const target = makeSong(candId, 'wy')
        const original = rendererCache.get(listId)!.find(s => s.id === songId)!
        const delayBroadcast = rng() < 0.35
        const updated = await store.confirmManualVersion(listId, original, target, async items => dbUpdate(items, delayBroadcast))
        oracleGlobal.set(songId, { targetId: candId, updatedAt: updated.meta.manualVersionUpdatedAt })
        if (listId === 'online_list') oracleOnlineDb.set(songId, { targetId: candId, updatedAt: updated.meta.manualVersionUpdatedAt })
      } else if (op === 2) {
        // Confirm restore original
        const original = rendererCache.get(listId)!.find(s => s.id === songId)!
        const updated = await store.confirmManualVersion(listId, original, original, async items => dbUpdate(items, false))
        oracleGlobal.set(songId, { targetId: null, updatedAt: updated.meta.manualVersionUpdatedAt })
        if (listId === 'online_list') oracleOnlineDb.set(songId, { targetId: null, updatedAt: updated.meta.manualVersionUpdatedAt })
      } else if (op === 3) {
        // Online playlist refresh (preserveVersionPreference=true) — even if renderer cache was stale!
        const freshRemote = songs.map(id => makeSong(id, 'kw', { name: `Refreshed-${step}-${id}` }))
        dbOverwrite('online_list', freshRemote, true)
      } else if (op === 4) {
        // Stale loadeddata interval backfill from lagging rendererCache — must NOT clobber DB version metadata!
        const staleRow = rendererCache.get('online_list')!.find(s => s.id === songId)!
        await dbUpdate([{ id: 'online_list', musicInfo: { ...staleRow, interval: `0${step % 9}:12` } }], false)
      } else if (op === 5) {
        // Cold restart: wipe memory and reload from disk
        resetManualVersionPrefs()
        store = makeStore()
        await store.initManualVersionPrefs()
        rendererCache = new Map([
          ['online_list', structuredClone(dbLists.get('online_list')!)],
          ['other_list', structuredClone(dbLists.get('other_list')!)],
        ])
      } else if (op === 6) {
        // Preview original + cancel + collectMusic copy must NEVER alter oracle/global
        const row = rendererCache.get(listId)!.find(s => s.id === songId)!
        const preview = createOriginalPreviewVersion(row)
        expect(getPreferredMusicInfo(preview).id).toBe(songId)
        const collectedCopy = JSON.parse(JSON.stringify(preview)) as LX.Music.MusicInfoOnline
        const expected = oracleGlobal.get(songId)?.targetId ?? songId
        expect(getPreferredMusicInfo(collectedCopy).id).toBe(expected)
      } else if (op === 7) {
        // Injected save failure OR DB failure using REAL dbUpdate must leave both SQLite and data.json untouched
        const original = rendererCache.get(listId)!.find(s => s.id === songId)!
        const beforeDbRow = structuredClone(dbLists.get(listId)!.find(s => s.id === songId)!)
        const beforeDisk = diskState.value ? structuredClone(diskState.value) : null
        if (rng() < 0.5) {
          failNextSave = true
          await expect(
            store.confirmManualVersion(listId, original, makeSong(candId, 'tx'), async items => dbUpdate(items, false)),
          ).rejects.toThrow('injected save failure')
        } else {
          await expect(
            store.confirmManualVersion(listId, original, makeSong(candId, 'tx'), async() => { throw new Error('injected db failure') }),
          ).rejects.toThrow('injected db failure')
        }
        expect(dbLists.get(listId)!.find(s => s.id === songId)).toEqual(beforeDbRow)
        if (beforeDisk) expect(diskState.value).toEqual(beforeDisk)
        else expect(diskState.value ?? { version: 1, records: {} }).toEqual({ version: 1, records: {} })
      } else if (op === 8) {
        // Remote sync reconciliation (mix valid newer, equal-ts tie, and corrupt row)
        const curTs = oracleGlobal.get(songId)?.updatedAt ?? 10
        const remoteTs = rng() < 0.5 ? curTs + 100 : curTs
        const remoteTarget = rng() < 0.25 ? null : makeSong(candId, 'kg')
        const remoteRow = makeSong(songId, 'kw', {}, {
          toggleMusicInfo: remoteTarget,
          manualVersionPinned: true,
          manualVersionUpdatedAt: remoteTs,
        })
        const corruptRow = makeSong('s0', 'kw', {}, {
          toggleMusicInfo: { id: 'bad', name: 'Bad', singer: 'Bad', source: 'kw', meta: {} } as any,
          manualVersionPinned: true,
          manualVersionUpdatedAt: remoteTs + 999,
        })
        await store.reconcileSyncedManualVersions([remoteRow, corruptRow])
        const decoded = decodeManualVersionRecord(songId, { toggleMusicInfo: remoteTarget, updatedAt: remoteTs })
        if (decoded) {
          const prev = oracleGlobal.get(songId)
          const cmp = prev
            ? compareManualVersionChoice(
              { toggleMusicInfo: decoded.toggleMusicInfo, updatedAt: decoded.updatedAt },
              { toggleMusicInfo: prev.targetId ? makeSong(prev.targetId) : null, updatedAt: prev.updatedAt },
            )
            : 1
          if (cmp > 0) {
            oracleGlobal.set(songId, { targetId: decoded.toggleMusicInfo?.id ?? null, updatedAt: decoded.updatedAt })
          }
        }
      } else {
        // 1-hop no-chaining check: even if s0 -> s1 and s1 -> c0, s0 resolves to s1 (never c0)
        const s0 = makeSong('s0', 'kw')
        const s1 = makeSong('s1', 'wy')
        const u0 = await store.confirmManualVersion('other_list', s0, s1, async items => dbUpdate(items, false))
        oracleGlobal.set('s0', { targetId: 's1', updatedAt: u0.meta.manualVersionUpdatedAt })
        const u1 = await store.confirmManualVersion('other_list', s1, makeSong('c0', 'tx'), async items => dbUpdate(items, false))
        oracleGlobal.set('s1', { targetId: 'c0', updatedAt: u1.meta.manualVersionUpdatedAt })
        expect(getPreferredMusicInfo(makeSong('s0', 'kw')).id).toBe('s1')
        expect(getPreferredMusicInfo(makeSong('s1', 'wy')).id).toBe('c0')
      }

      // Assert global invariants AND raw disk/DB row invariants directly on EVERY step
      for (const id of songs) {
        const expected = oracleGlobal.get(id)
        const freshSearchItem = makeSong(id, 'kw')
        const expectedId = expected ? (expected.targetId ?? id) : id
        expect(getPreferredMusicInfo(freshSearchItem).id).toBe(expectedId)
        expect(getVersionPreference(freshSearchItem)).toBe(expected ? 'manual' : 'original')

        // Raw data.json record must match oracleGlobal directly
        const diskRec = diskState.value?.records[id]
        if (expected) {
          expect(diskRec?.updatedAt).toBe(expected.updatedAt)
          expect(diskRec?.toggleMusicInfo?.id ?? null).toBe(expected.targetId)
        } else {
          expect(diskRec).toBeUndefined()
        }

        // Raw online_list DB row must directly preserve its own confirmed version fields across refresh/interval backfill
        const dbRow = dbLists.get('online_list')!.find(s => s.id === id)!
        const expectedDb = oracleOnlineDb.get(id)
        if (expectedDb) {
          expect(dbRow.meta.manualVersionPinned).toBe(true)
          expect(dbRow.meta.manualVersionUpdatedAt).toBe(expectedDb.updatedAt)
          expect(dbRow.meta.toggleMusicInfo?.id ?? null).toBe(expectedDb.targetId)
        } else {
          expect(dbRow.meta.manualVersionPinned).toBeUndefined()
          expect(dbRow.meta.toggleMusicInfo).toBeUndefined()
        }
      }
    }
  })

  it('UI source tags resolve reactive preferred source (wy -> ytm -> restore wy) instead of stale item.source', () => {
    const wySong = makeSong('wy_999', 'wy')
    const ytmSong = makeSong('ytm_abc', 'ytm')
    const displayedSource = computed(() => getPreferredMusicInfo(wySong).source)

    expect(displayedSource.value).toBe('wy')

    const switched = createManualVersion(wySong, ytmSong)
    setManualVersionPreference(switched)
    expect(displayedSource.value).toBe('ytm')

    const restored = createManualVersion(switched, wySong)
    setManualVersionPreference(restored)
    expect(displayedSource.value).toBe('wy')

    // Ensure list & modal templates do not regress back to raw item.source display
    const repoRoot = path.resolve(__dirname, '../../../../')
    const musicListVue = fs.readFileSync(path.join(repoRoot, 'src/renderer/views/List/MusicList/index.vue'), 'utf8')
    expect(musicListVue).not.toContain('{{ item.source }}')
    expect(musicListVue).toContain('{{ getPreferredSource(item) }}')

    const onlineListVue = fs.readFileSync(path.join(repoRoot, 'src/renderer/components/material/OnlineList/index.vue'), 'utf8')
    expect(onlineListVue).not.toContain('sourceNames[item.source]')
    expect(onlineListVue).toContain('sourceNames[getPreferredSource(item)]')

    const searchListVue = fs.readFileSync(path.join(repoRoot, 'src/renderer/views/List/MusicList/components/SearchList.vue'), 'utf8')
    expect(searchListVue).not.toContain('{{ item.source }}')
    expect(searchListVue).toContain('{{ getPreferredSource(item) }}')

    const duplicateModalVue = fs.readFileSync(path.join(repoRoot, 'src/renderer/views/List/MyList/components/DuplicateMusicModal.vue'), 'utf8')
    expect(duplicateModalVue).not.toContain('{{ item.musicInfo.source }}')
    expect(duplicateModalVue).toContain('{{ getPreferredSource(item.musicInfo) }}')
  })
})
