import { describe, expect, it } from 'vitest'
import defaultSetting from '@common/defaultSetting'
import { toMD5 } from '@common/utils/nodejs'
import {
  PORTABLE_SETTING_KEYS,
  adaptImportedSettingForDesktop,
  applyPortableSettingToDesktop,
  extractPortableSetting,
} from './portableSetting'
import {
  BUILTIN_YTM_API_ID,
  buildPortableUserApiSyncData,
  decodePortableUserApiScript,
  mergePortableUserApiSyncData,
  remapApiSelectionToLocal,
} from './userApiPortable'
import zlib from 'node:zlib'

/** Mirror of mobile's extractPortableSetting algorithm to verify byte-for-byte MD5 parity. */
const extractMobilePortable = (mobileSetting: Record<string, any>) => {
  const raw: Record<string, any> = {}
  raw.autoTheme = Boolean(mobileSetting['common.isAutoTheme'])
  for (const key of PORTABLE_SETTING_KEYS) {
    if (mobileSetting[key] !== undefined) raw[key] = mobileSetting[key]
  }
  if (mobileSetting['theme.id'] && mobileSetting['theme.id'] !== 'auto') {
    raw.themeId = mobileSetting['theme.id']
  }
  const sorted: Record<string, any> = {}
  for (const key of Object.keys(raw).sort()) {
    sorted[key] = raw[key]
  }
  return sorted
}

describe('portableSetting desktop ↔ mobile canonicalization & MD5 parity', () => {
  it('has exact 30 sorted direct keys and produces byte-identical MD5 with mobile for regular and auto themes', () => {
    expect(PORTABLE_SETTING_KEYS).toHaveLength(30)
    expect([...PORTABLE_SETTING_KEYS]).toEqual([...PORTABLE_SETTING_KEYS].sort())

    // Regular theme
    const desktopSetting: LX.AppSetting = {
      ...defaultSetting,
      'theme.id': 'blue_plus',
      'theme.lightId': 'green',
      'theme.darkId': 'black',
      'list.isShowAlbumName': true,
      'list.isShowInterval': false,
      'player.togglePlayMethod': 'random',
      'recommend.ytm.enable': true,
    }
    const mobileEquiv: Record<string, any> = {
      'common.isAutoTheme': false,
      'theme.id': 'blue_plus',
    }
    for (const key of PORTABLE_SETTING_KEYS) {
      mobileEquiv[key] = desktopSetting[key]
    }

    const desktopPayload = { version: 1, portable: extractPortableSetting(desktopSetting) }
    const mobilePayload = { version: 1, portable: extractMobilePortable(mobileEquiv) }
    expect(Object.keys(desktopPayload.portable)).toEqual(Object.keys(desktopPayload.portable).sort())
    expect(JSON.stringify(desktopPayload)).toBe(JSON.stringify(mobilePayload))
    expect(toMD5(JSON.stringify(desktopPayload))).toBe(toMD5(JSON.stringify(mobilePayload)))

    // Auto theme (desktop theme.id='auto' ↔ mobile common.isAutoTheme=true + theme.id=lightId)
    const desktopAuto: LX.AppSetting = {
      ...desktopSetting,
      'theme.id': 'auto',
      'theme.lightId': 'green',
    }
    const mobileAuto: Record<string, any> = {
      ...mobileEquiv,
      'common.isAutoTheme': true,
      'theme.id': 'green',
    }
    const desktopAutoPayload = { version: 1, portable: extractPortableSetting(desktopAuto) }
    const mobileAutoPayload = { version: 1, portable: extractMobilePortable(mobileAuto) }
    expect(JSON.stringify(desktopAutoPayload)).toBe(JSON.stringify(mobileAutoPayload))
    expect(toMD5(JSON.stringify(desktopAutoPayload))).toBe(toMD5(JSON.stringify(mobileAutoPayload)))
  })

  it('applies portable setting updates back to desktop cleanly including autoTheme toggle', () => {
    expect(applyPortableSettingToDesktop({
      autoTheme: true,
      themeId: 'pink',
      'player.volume': 0.7,
      'desktopLyric.width': 100, // non-portable must be ignored
      'sync.enable': true, // non-portable must be ignored
    })).toEqual({
      'player.volume': 0.7,
      'theme.id': 'auto',
    })

    expect(applyPortableSettingToDesktop(
      { autoTheme: false, 'theme.lightId': 'green' },
      { 'theme.id': 'auto', 'theme.lightId': 'green' },
    )).toEqual({
      'theme.lightId': 'green',
      'theme.id': 'green',
    })
  })

  it('sanitizes mobile-origin setting imports and preserves platform-safe keys only', () => {
    const mobileRaw = {
      version: '2.2',
      'common.isAutoTheme': true,
      'theme.id': 'green',
      'theme.lightId': 'green',
      'theme.darkId': 'black',
      'desktopLyric.width': 100,
      'desktopLyric.style.fontSize': 180,
      'sync.enable': true,
      'common.apiSource': 'user_api_mobile_random_1',
      'ai.apiKey': 'sk-should-not-import',
      'player.playbackRate': 1.25,
      'list.isShowAlbumName': true,
    }
    const patch = adaptImportedSettingForDesktop(mobileRaw, 'mobile', {
      apiSource: 'user_api_local_1',
      apiSourceBackups: ['user_api_local_2'],
    })
    expect(patch['theme.id']).toBe('auto')
    expect(patch['player.playbackRate']).toBe(1.25)
    expect(patch['list.isShowAlbumName']).toBe(true)
    expect(patch['common.apiSource']).toBe('user_api_local_1')
    expect(patch['common.apiSourceBackups']).toEqual(['user_api_local_2'])
    expect(patch['desktopLyric.width']).toBeUndefined()
    expect(patch['desktopLyric.style.fontSize']).toBeUndefined()
    expect(patch['sync.enable']).toBeUndefined()
    expect(patch['ai.apiKey']).toBeUndefined()
  })

  it('runs migrateSetting on legacy desktop v1 imports, strips ai.apiKey, skips common.isAgreePact, and drops unmatched user_api IDs', () => {
    const legacyV1 = {
      version: '1.0.59',
      langId: 'en-us',
      apiSource: 'user_api_missing_999',
      sourceNameType: 'alias',
      isAgreePact: false,
      player: {
        volume: 0.5,
      },
      'ai.apiKey': 'sk-leaked',
    }
    const patch = adaptImportedSettingForDesktop(
      legacyV1,
      'desktop',
      undefined,
      new Set(['user_api_installed_1']),
    )
    expect(patch['common.langId']).toBe('en-us')
    expect(patch['common.sourceNameType']).toBe('alias')
    expect(patch['player.volume']).toBe(0.5)
    expect(patch['common.apiSource']).toBeUndefined()
    expect(patch['common.isAgreePact']).toBeUndefined()
    expect(patch['ai.apiKey']).toBeUndefined()

    const v2Desktop = {
      version: '2.0.0',
      'common.windowSizeId': 2,
      'common.isAgreePact': false,
      'common.langId': 'zh_tw',
      'player.volume': 0.8,
    }
    const v2Patch = adaptImportedSettingForDesktop(v2Desktop, 'desktop')
    expect(v2Patch['common.isAgreePact']).toBeUndefined()
    expect(v2Patch['common.langId']).toBe('zh-tw')
    expect(v2Patch['player.volume']).toBe(0.8)
  })

  it('normalizes mobile underscore common.langId to desktop hyphen format and drops unsupported locales', async() => {
    expect(applyPortableSettingToDesktop({ 'common.langId': 'zh_cn' })).toEqual({ 'common.langId': 'zh-cn' })
    expect(applyPortableSettingToDesktop({ 'common.langId': 'EN_US' })).toEqual({ 'common.langId': 'en-us' })
    expect(applyPortableSettingToDesktop({ 'common.langId': 'fr_fr' })).toEqual({})
    expect(applyPortableSettingToDesktop({ 'common.langId': null })).toEqual({ 'common.langId': null })

    const mobileBackupPatch = adaptImportedSettingForDesktop({
      'common.isAutoTheme': false,
      'common.langId': 'zh_cn',
      'theme.id': 'green',
    }, 'mobile')
    expect(mobileBackupPatch['common.langId']).toBe('zh-cn')

    const unsupportedMobilePatch = adaptImportedSettingForDesktop({
      'common.isAutoTheme': false,
      'common.langId': 'ja_jp',
    }, 'mobile')
    expect(unsupportedMobilePatch['common.langId']).toBeUndefined()

    const { createI18n } = await import('../../lang/i18n')
    const i18n = createI18n()
    i18n.setLanguage('en_us' as any)
    expect(i18n.locale).toBe('en-us')
    expect(typeof i18n.getMessage('ok')).toBe('string')
    i18n.setLanguage('invalid_locale' as any)
    expect(i18n.locale).toBe('zh-cn')
    expect(typeof i18n.getMessage('ok')).toBe('string')
  })
})

describe('userApiPortable cross-device deduplication, gz_ decode, and selection remapping', () => {
  const scriptA = '/**\n * @name Source A\n * @version 1.0.0\n */\nconsole.log("A")'
  const scriptB = '/**\n * @name Source B\n * @version 2.0.0\n */\nconsole.log("B")'
  const gzScriptA = 'gz_' + zlib.deflateSync(Buffer.from(scriptA, 'utf8')).toString('base64')

  it('decodes gz_ compressed scripts, deduplicates by MD5, and sorts deterministically', () => {
    expect(decodePortableUserApiScript(gzScriptA)).toBe(scriptA)
    const syncData = buildPortableUserApiSyncData(
      [
        { id: 'user_api_b', name: 'Source B', description: '', allowShowUpdateAlert: true, script: scriptB },
        { id: 'user_api_a', name: 'Source A', description: '', allowShowUpdateAlert: true, script: gzScriptA },
        { id: 'user_api_a_dup', name: 'Dup A', description: '', allowShowUpdateAlert: true, script: scriptA },
      ],
      'user_api_a',
      ['user_api_b', 'user_api_a'],
      toMD5,
    )
    expect(syncData.apis).toHaveLength(2)
    expect(syncData.apis[0].hash.localeCompare(syncData.apis[1].hash)).toBeLessThan(0)
    expect(syncData.primaryHash).toBe(toMD5(scriptA))
    expect(syncData.backupHashes).toEqual([toMD5(scriptB)])
  })

  it('remaps ytm_builtin and custom hashes to local IDs and merges bidirectional sync payloads', () => {
    const localItems = [
      { id: 'user_api_local_a', name: 'A', description: '', allowShowUpdateAlert: true, script: scriptA },
      { id: 'user_api_local_b', name: 'B', description: '', allowShowUpdateAlert: true, script: scriptB },
    ]
    expect(remapApiSelectionToLocal(localItems, {
      primaryHash: BUILTIN_YTM_API_ID,
      backupHashes: [toMD5(scriptB), toMD5(scriptA)],
    }, toMD5)).toEqual({
      apiSource: BUILTIN_YTM_API_ID,
      apiSourceBackups: ['user_api_local_b', 'user_api_local_a'],
    })

    const localSync = buildPortableUserApiSyncData([localItems[0]], 'user_api_local_a', [], toMD5)
    const remoteSync = buildPortableUserApiSyncData([localItems[1]], 'user_api_local_b', [], toMD5)
    const merged = mergePortableUserApiSyncData(localSync, remoteSync, toMD5)
    expect(merged.apis.map(a => a.hash)).toEqual([toMD5(scriptA), toMD5(scriptB)].sort((a, b) => a.localeCompare(b)))
    expect(merged.primaryHash).toBe(toMD5(scriptA))
  })
})
