import defaultSetting from '@common/defaultSetting'
import migrateSetting from './migrateSetting'

/**
 * 跨平台（Desktop ↔ Mobile）安全的设置白名单与转换器。
 * 保证不同平台的单位差异字段（如 desktopLyric.width px vs %、desktopLyric.style.fontSize 20 vs 180、
 * sync.enable 服务端/客户端语义、本机随机 user_api_* ID、敏感密钥 ai.apiKey）不会互相污染。
 */

export type ConfigPlatform = 'desktop' | 'mobile' | 'unknown'

export const SENSITIVE_SETTING_KEYS = ['ai.apiKey'] as const

/** Desktop 与 Mobile 语义和取值单位完全一致的设置键（按字典序排列以保证 MD5 稳定）。 */
export const PORTABLE_SETTING_KEYS = [
  'common.langId',
  'common.sourceNameType',
  'desktopLyric.style.lyricPlayedColor',
  'desktopLyric.style.lyricShadowColor',
  'desktopLyric.style.lyricUnplayColor',
  'desktopLyric.style.opacity',
  'download.fileName',
  'list.addMusicLocationType',
  'list.isClickPlayList',
  'list.isSaveScrollLocation',
  'list.isShowAlbumName',
  'list.isShowInterval',
  'list.isShowSource',
  'playDetail.isShowLyricProgressSetting',
  'playDetail.style.align',
  'player.isAutoCleanPlayedList',
  'player.isS2t',
  'player.isSavePlayTime',
  'player.isShowLyricRoma',
  'player.isShowLyricTranslation',
  'player.playQuality',
  'player.playbackRate',
  'player.startupAutoPlay',
  'player.togglePlayMethod',
  'player.volume',
  'recommend.ytm.enable',
  'search.isShowHistorySearch',
  'search.isShowHotSearch',
  'theme.darkId',
  'theme.lightId',
] as const

export type PortableDirectKey = typeof PORTABLE_SETTING_KEYS[number]

/** 跨平台规范化便携设置载荷（键按字典序排列，供 setting:1 同步与跨端备份共用）。 */
export type PortableSetting = Partial<Pick<LX.AppSetting, PortableDirectKey>> & {
  autoTheme?: boolean
  themeId?: string
}

const DESKTOP_ONLY_MARKERS = [
  'common.windowSizeId',
  'common.tray.enable',
  'tray.enable',
  'sync.mode',
  'desktopLyric.x',
  'desktopLyric.y',
  'common.sidebarCollapsed',
]

const MOBILE_ONLY_MARKERS = [
  'common.isAutoTheme',
  'common.drawerLayoutPosition',
  'common.homePageScroll',
  'playDetail.vertical.style.lrcFontSize',
  'player.isHandleAudioFocus',
]

export const stripSensitiveSettingObject = <T extends Record<string, any>>(setting: T): T => {
  const copy: Record<string, any> = { ...setting }
  for (const key of SENSITIVE_SETTING_KEYS) {
    if (key in copy) copy[key] = ''
  }
  return copy as T
}

export const detectSettingPlatform = (raw: Record<string, any>, explicitPlatform?: unknown): ConfigPlatform => {
  if (explicitPlatform === 'desktop' || explicitPlatform === 'mobile') return explicitPlatform
  if (MOBILE_ONLY_MARKERS.some(k => k in raw)) return 'mobile'
  if (DESKTOP_ONLY_MARKERS.some(k => k in raw)) return 'desktop'
  const lyricWidth = raw['desktopLyric.width']
  const lyricFont = raw['desktopLyric.style.fontSize']
  if (typeof lyricWidth === 'number' && lyricWidth > 100) return 'desktop'
  if (typeof lyricFont === 'number' && lyricFont >= 80) return 'mobile'
  if (raw['theme.id'] === 'auto') return 'desktop'
  return 'unknown'
}

export const DESKTOP_SUPPORTED_LANG_IDS = ['en-us', 'ko-kr', 'zh-cn', 'zh-tw'] as const
const DESKTOP_LANG_ID_SET = new Set<string>(DESKTOP_SUPPORTED_LANG_IDS)

/**
 * 将跨端语言 ID 规范化为桌面版支持的 BCP-47 小写连字符格式（或 null）；
 * 不支持的语言（如无效字符串或未知区域）返回 undefined 以便跳过，防止覆盖有效本地语言。
 */
export const normalizeDesktopLangId = (value: unknown): LX.AppSetting['common.langId'] | undefined => {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase().replace(/_/g, '-')
  if (!DESKTOP_LANG_ID_SET.has(normalized)) return undefined
  return normalized as LX.AppSetting['common.langId']
}

const isValidValueForKey = (key: keyof LX.AppSetting, value: unknown): boolean => {
  const defaultVal: unknown = defaultSetting[key]
  if (defaultVal === undefined) return false
  if (defaultVal === null) return value === null || typeof value === 'string'
  if (Array.isArray(defaultVal)) return Array.isArray(value)
  return typeof value === typeof defaultVal
}

/** 从桌面版 AppSetting 提取规范化、键排序的便携设置快照（与移动版字节级 MD5 对齐）。 */
export const extractPortableSetting = (setting: LX.AppSetting): PortableSetting => {
  const raw: Record<string, any> = {}
  const isAutoTheme = setting['theme.id'] === 'auto'
  raw.autoTheme = isAutoTheme
  for (const key of PORTABLE_SETTING_KEYS) {
    if (setting[key] === undefined) continue
    if (key === 'common.langId') {
      const normalizedLang = normalizeDesktopLangId(setting[key])
      if (normalizedLang !== undefined) raw[key] = normalizedLang
      continue
    }
    raw[key] = setting[key]
  }
  const resolvedThemeId = isAutoTheme ? setting['theme.lightId'] : setting['theme.id']
  if (resolvedThemeId && resolvedThemeId !== 'auto') {
    raw.themeId = resolvedThemeId
  }
  const sorted: Record<string, any> = {}
  for (const key of Object.keys(raw).sort()) {
    sorted[key] = raw[key]
  }
  return sorted as PortableSetting
}

/** 将规范化便携设置映射回桌面版 Partial<LX.AppSetting>。 */
export const applyPortableSettingToDesktop = (
  portable: Record<string, any>,
  currentSetting?: Partial<LX.AppSetting>,
): Partial<LX.AppSetting> => {
  const patch: Partial<LX.AppSetting> = {}
  const patchRecord = patch as Record<string, any>
  for (const key of PORTABLE_SETTING_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(portable, key)) continue
    const val = portable[key]
    if (key === 'common.langId') {
      const normalizedLang = normalizeDesktopLangId(val)
      if (normalizedLang !== undefined) patch['common.langId'] = normalizedLang
      continue
    }
    if (!isValidValueForKey(key, val)) continue
    patchRecord[key] = val
  }
  if (portable.autoTheme === true) {
    patch['theme.id'] = 'auto'
  } else if (typeof portable.themeId === 'string' && portable.themeId && portable.themeId !== 'auto') {
    patch['theme.id'] = portable.themeId
  } else if (portable.autoTheme === false && currentSetting?.['theme.id'] === 'auto') {
    const portableLight = typeof portable['theme.lightId'] === 'string' && portable['theme.lightId'].length > 0 ? portable['theme.lightId'] : null
    const currentLight = currentSetting['theme.lightId'] && currentSetting['theme.lightId'].length > 0 ? currentSetting['theme.lightId'] : null
    patch['theme.id'] = portableLight ?? currentLight ?? defaultSetting['theme.lightId']
  }
  return patch
}

export interface ApiSourceRemapResult {
  apiSource?: string
  apiSourceBackups?: string[]
}

const isUserApiId = (id: unknown): id is string => typeof id === 'string' && id.startsWith('user_api_')

/**
 * 将导入的原始 setting 对象适配为安全的桌面版 Partial<LX.AppSetting>：
 * - 移动版（mobile）备份：仅导入跨端便携白名单，映射 common.isAutoTheme → theme.id:'auto'，
 *   跳过单位冲突键（desktopLyric.width / desktopLyric.style.fontSize / sync.enable）、未匹配 apiSource 及 ai.apiKey；
 * - 桌面版（desktop / unknown）备份：运行 migrateSetting 兼容旧格式，跳过敏感键 ai.apiKey 与 common.isAgreePact，
 *   并在存在 apiSourceRefs 重映射结果或本地源清单时过滤未匹配的 user_api_*。
 */
export const adaptImportedSettingForDesktop = (
  rawSetting: Record<string, any> | null | undefined,
  explicitPlatform?: unknown,
  remappedApi?: ApiSourceRemapResult,
  availableApiIds?: ReadonlySet<string>,
): Partial<LX.AppSetting> => {
  if (!rawSetting || typeof rawSetting !== 'object') return {}
  const sanitized = stripSensitiveSettingObject(rawSetting)
  const platform = detectSettingPlatform(sanitized, explicitPlatform)
  const patch: Partial<LX.AppSetting> = {}
  const patchRecord = patch as Record<string, any>

  if (platform === 'mobile') {
    for (const key of PORTABLE_SETTING_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(sanitized, key)) continue
      const val = sanitized[key]
      if (key === 'common.langId') {
        const normalizedLang = normalizeDesktopLangId(val)
        if (normalizedLang !== undefined) patch['common.langId'] = normalizedLang
        continue
      }
      if (!isValidValueForKey(key, val)) continue
      patchRecord[key] = val
    }
    if (sanitized['common.isAutoTheme'] === true) {
      patch['theme.id'] = 'auto'
    } else if (typeof sanitized['theme.id'] === 'string' && sanitized['theme.id'] && sanitized['theme.id'] !== 'auto') {
      patch['theme.id'] = sanitized['theme.id']
    }
  } else {
    const migrated = migrateSetting({ ...sanitized }) as Record<string, any>
    for (const [k, val] of Object.entries(migrated)) {
      const key = k as keyof LX.AppSetting
      if (
        key === 'version' ||
        key === 'ai.apiKey' ||
        key === 'common.isAgreePact' ||
        key === 'common.apiSource' ||
        key === 'common.apiSourceBackups'
      ) continue
      if (platform === 'unknown') {
        if (key === 'sync.enable') continue
        if (key === 'desktopLyric.width' && typeof val === 'number' && val <= 100) continue
        if (key === 'desktopLyric.style.fontSize' && typeof val === 'number' && val >= 80) continue
      }
      if (key === 'common.langId') {
        const normalizedLang = normalizeDesktopLangId(val)
        if (normalizedLang !== undefined) patch['common.langId'] = normalizedLang
        continue
      }
      if (!isValidValueForKey(key, val)) continue
      patchRecord[key] = Array.isArray(val) ? [...val] : val
    }
    if (!remappedApi) {
      const rawSource = migrated['common.apiSource']
      if (typeof rawSource === 'string' && rawSource) {
        if (!isUserApiId(rawSource) || !availableApiIds || availableApiIds.has(rawSource)) {
          patch['common.apiSource'] = rawSource
        }
      }
      const rawBackups = migrated['common.apiSourceBackups']
      if (Array.isArray(rawBackups)) {
        const filtered = rawBackups.filter((id): id is string =>
          typeof id === 'string' && (!isUserApiId(id) || !availableApiIds || availableApiIds.has(id)),
        )
        patch['common.apiSourceBackups'] = filtered
      }
    }
  }

  if (remappedApi?.apiSource !== undefined) {
    patch['common.apiSource'] = remappedApi.apiSource
  } else if (platform === 'mobile' && sanitized['common.apiSource'] === 'ytm_builtin') {
    patch['common.apiSource'] = 'ytm_builtin'
  }
  if (remappedApi?.apiSourceBackups !== undefined) {
    patch['common.apiSourceBackups'] = [...remappedApi.apiSourceBackups]
  }

  return patch
}
