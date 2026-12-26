import { describe, expect, it, vi } from 'vitest'
import defaultSetting from '@common/defaultSetting'
import { toMD5 } from '@common/utils/nodejs'
import { BUILTIN_YTM_API_ID, buildPortableUserApiSyncData } from '@common/utils/userApiPortable'
import {
  applyExtendedBackupPayload,
  buildAllDataV2BackupPayload,
  buildImportedUserListUpdate,
  buildSettingV2BackupPayload,
  prepareImportedSettingPatch,
} from './backupInterop'

const makeOnlineSong = (id: string): LX.Music.MusicInfoOnline => ({
  id,
  name: `Song ${id}`,
  singer: 'Artist',
  source: 'wy',
  interval: '03:00',
  meta: {
    songId: id,
    albumName: 'Album',
    picUrl: '',
    qualitys: [{ type: '128k', size: '3MB' }],
    _qualitys: { '128k': { size: '3MB' } },
  },
})

describe('backupInterop .lxmc v2 export & cross-platform import', () => {
  const scriptA = '/**\n * @name Alpha\n * @version 1.0\n */\nconsole.log("alpha")'
  const userApiData = buildPortableUserApiSyncData(
    [{ id: 'user_api_alpha', name: 'Alpha', description: 'desc', allowShowUpdateAlert: true, script: scriptA }],
    'user_api_alpha',
    [],
    toMD5,
  )

  it('exports platform-tagged setting_v2 and allData_v2 while stripping ai.apiKey', () => {
    const setting: LX.AppSetting = {
      ...defaultSetting,
      'ai.apiKey': 'sk-top-secret',
      'ai.model': 'gpt-4o-mini',
      'common.apiSource': 'user_api_alpha',
    }
    const settingBackup = buildSettingV2BackupPayload(setting, userApiData)
    expect(settingBackup.type).toBe('setting_v2')
    expect(settingBackup.platform).toBe('desktop')
    expect(settingBackup.data['ai.apiKey']).toBe('')
    expect(settingBackup.data['ai.model']).toBe('gpt-4o-mini')
    expect(settingBackup.userApis).toHaveLength(1)
    expect(settingBackup.userApis[0].hash).toBe(toMD5(scriptA))
    expect(settingBackup.apiSourceRefs).toEqual({
      primaryHash: toMD5(scriptA),
      backupHashes: [],
    })

    const allDataBackup = buildAllDataV2BackupPayload({
      setting,
      playList: [{ id: 'default', name: '试听列表', list: [] }],
      dislikeRules: 'bad song@bad singer',
      manualVersionPrefs: {
        version: 1,
        records: {
          kw_1: { toggleMusicInfo: makeOnlineSong('wy_1'), updatedAt: 1000 },
        },
      },
      userApiData,
    })
    expect(allDataBackup.type).toBe('allData_v2')
    expect(allDataBackup.platform).toBe('desktop')
    expect(allDataBackup.setting['ai.apiKey']).toBe('')
    expect(allDataBackup.dislikeRules).toBe('bad song@bad singer')
    expect(allDataBackup.manualVersionPrefs.records.kw_1.updatedAt).toBe(1000)
    expect(allDataBackup.userApis).toEqual(userApiData.apis)
    expect(allDataBackup.apiSourceRefs.primaryHash).toBe(toMD5(scriptA))
  })

  it('imports mobile allData_v2 with userApis remapping, dislikeRules, manualVersionPrefs, and sanitized settings', async() => {
    const importPortableUserApis = vi.fn(async() => ({
      apiList: [{ id: 'user_api_remapped_1', name: 'Alpha', description: '', allowShowUpdateAlert: true }],
      remapped: { apiSource: 'user_api_remapped_1', apiSourceBackups: [] },
    }))
    const onApiListUpdated = vi.fn()
    const overwriteDislikeRules = vi.fn(async() => {})
    const mergeManualVersionPrefs = vi.fn(async() => {})

    const mobileBackup = {
      type: 'allData_v2',
      platform: 'mobile',
      setting: {
        version: '2.2',
        'common.isAutoTheme': true,
        'theme.id': 'green',
        'desktopLyric.width': 100,
        'desktopLyric.style.fontSize': 180,
        'sync.enable': true,
        'common.apiSource': 'user_api_mobile_old',
        'player.togglePlayMethod': 'singleLoop',
        'ai.apiKey': 'sk-mobile-secret',
      },
      dislikeRules: 'noise@artist',
      manualVersionPrefs: {
        version: 1,
        records: {
          kw_2: { toggleMusicInfo: makeOnlineSong('wy_2'), updatedAt: 2000 },
        },
      },
      userApis: userApiData.apis,
      apiSourceRefs: {
        primaryHash: toMD5(scriptA),
        backupHashes: [],
      },
    }

    const { remappedApi, latestApiList } = await applyExtendedBackupPayload(mobileBackup, {
      importPortableUserApis,
      onApiListUpdated,
      overwriteDislikeRules,
      mergeManualVersionPrefs,
    })

    expect(importPortableUserApis).toHaveBeenCalledWith(userApiData.apis, {
      primaryHash: toMD5(scriptA),
      backupHashes: [],
    })
    expect(onApiListUpdated).toHaveBeenCalledTimes(1)
    expect(overwriteDislikeRules).toHaveBeenCalledWith('noise@artist')
    expect(mergeManualVersionPrefs).toHaveBeenCalledWith(mobileBackup.manualVersionPrefs)

    const patch = prepareImportedSettingPatch({
      rawSetting: mobileBackup.setting,
      explicitPlatform: mobileBackup.platform,
      remappedApi,
      availableApiIds: new Set(latestApiList?.map(a => a.id) ?? []),
    })
    expect(patch['theme.id']).toBe('auto')
    expect(patch['player.togglePlayMethod']).toBe('singleLoop')
    expect(patch['common.apiSource']).toBe('user_api_remapped_1')
    expect(patch['desktopLyric.width']).toBeUndefined()
    expect(patch['desktopLyric.style.fontSize']).toBeUndefined()
    expect(patch['sync.enable']).toBeUndefined()
    expect(patch['ai.apiKey']).toBeUndefined()
  })

  it('handles ytm_builtin apiSourceRefs even when userApis is empty', async() => {
    const importPortableUserApis = vi.fn(async() => ({
      apiList: [],
      remapped: { apiSource: BUILTIN_YTM_API_ID, apiSourceBackups: [] },
    }))
    const { remappedApi } = await applyExtendedBackupPayload({
      type: 'setting_v2',
      platform: 'mobile',
      userApis: [],
      apiSourceRefs: { primaryHash: BUILTIN_YTM_API_ID, backupHashes: [] },
    }, { importPortableUserApis })
    expect(remappedApi).toEqual({ apiSource: BUILTIN_YTM_API_ID, apiSourceBackups: [] })
  })
})

describe('MyList useShare buildImportedUserListUpdate metadata protection', () => {
  it('preserves local cover/desc/author when omitted from imported mobile/legacy playlist', () => {
    const existing: LX.List.UserListInfo = {
      id: 'userlist_1',
      name: 'My Favorites',
      source: 'wy',
      sourceListId: '12345',
      locationUpdateTime: 1111,
      cover: 'https://img.example/cover.jpg',
      desc: 'My rich description',
      author: 'Curator',
    }
    const incomingFromOldMobile: LX.List.UserListInfo = {
      id: 'userlist_1',
      name: 'Imported Name',
      source: 'wy',
      sourceListId: '12345',
      locationUpdateTime: null,
    }

    const merged = buildImportedUserListUpdate(incomingFromOldMobile, existing)
    expect(merged.name).toBe('My Favorites')
    expect(merged.cover).toBe('https://img.example/cover.jpg')
    expect(merged.desc).toBe('My rich description')
    expect(merged.author).toBe('Curator')
  })

  it('updates cover/desc/author when explicitly present on imported playlist', () => {
    const existing: LX.List.UserListInfo = {
      id: 'userlist_1',
      name: 'My Favorites',
      source: 'wy',
      sourceListId: '12345',
      locationUpdateTime: 1111,
      cover: 'https://img.example/old.jpg',
      desc: 'Old desc',
      author: 'Old author',
    }
    const incoming: LX.List.UserListInfo = {
      id: 'userlist_1',
      name: 'My Favorites',
      source: 'wy',
      sourceListId: '12345',
      locationUpdateTime: 2222,
      cover: 'https://img.example/new.jpg',
      desc: 'New desc',
      author: 'New author',
    }

    const merged = buildImportedUserListUpdate(incoming, existing)
    expect(merged.cover).toBe('https://img.example/new.jpg')
    expect(merged.desc).toBe('New desc')
    expect(merged.author).toBe('New author')
  })
})
