import {
  downloadTasksGet,
  // downloadListClear,
  downloadTasksCreate,
  downloadTasksRemove,
  downloadTasksUpdate,
} from '@renderer/utils/ipc'
import {
  downloadList,
} from './state'
import { markRaw, toRaw } from '@common/utils/vueTools'
import { getMusicUrl, getVersionMusicUrl, getPicUrl, getLyricInfo } from '@renderer/core/music/online'
import { BUILTIN_YTM_QUALITIES, canDirectDownload } from '@renderer/core/music/sourceCapabilities'
import { getDownloadBoundMusicInfo, getPreferredMusicInfo, hasGlobalManualVersionPref } from '@renderer/core/music/version'
import { unwrapMusicInfo, unwrapMusicInfos } from '@renderer/store/list/listManage/rawUnwrap'
import { stripNestedVersionPreference } from '@common/utils/musicVersion'
import { isYtmStreamUrlExpired } from '@renderer/utils/musicSdk/ytm/streamUtils'
import { resolveLiveYtmProxy } from '@renderer/utils/musicSdk/ytm/runtimeContext'
import { getExt, getMusicType } from '@renderer/worker/download/utils'
import { appSetting } from '../setting'
import { qualityList } from '..'
import { proxyCallback } from '@renderer/worker/utils'
import { arrPush, arrUnshift, joinPath } from '@renderer/utils'
import { DOWNLOAD_STATUS } from '@common/constants'
import { proxy } from '../index'
import { buildSavePath } from './utils'

const waitingUpdateTasks = new Map<string, LX.Download.ListItem>()
let timer: NodeJS.Timeout | null = null
const throttleUpdateTask = (tasks: LX.Download.ListItem[]) => {
  for (const task of tasks) waitingUpdateTasks.set(task.id, toRaw(task))
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    void downloadTasksUpdate(Array.from(waitingUpdateTasks.values()))
    waitingUpdateTasks.clear()
  }, 100)
}

const runingTask = new Map<string, LX.Download.ListItem>()
const taskOpEpoch = new Map<string, number>()
const bumpTaskEpoch = (id: string): number => {
  const next = (taskOpEpoch.get(id) ?? 0) + 1
  taskOpEpoch.set(id, next)
  return next
}
const isTaskEpochCurrent = (id: string, epoch: number): boolean => taskOpEpoch.get(id) === epoch

// const initDownloadList = (list: LX.Download.ListItem[]) => {
//   downloadList.splice(0, downloadList.length, ...list)
// }

export const getDownloadList = async(): Promise<LX.Download.ListItem[]> => {
  if (!downloadList.length) {
    const list = await downloadTasksGet()
    for (const downloadInfo of list) {
      const bound = getDownloadBoundMusicInfo(downloadInfo)
      downloadInfo.metadata.musicInfo = withDownloadBoundTarget(
        downloadInfo.metadata.musicInfo,
        bound.id !== downloadInfo.metadata.musicInfo.id ? bound : null,
      )
      markRaw(downloadInfo.metadata)
      switch (downloadInfo.status) {
        case DOWNLOAD_STATUS.RUN:
        case DOWNLOAD_STATUS.WAITING:
          downloadInfo.status = DOWNLOAD_STATUS.PAUSE
          downloadInfo.statusText = window.i18n.t('download___status_paused')
        default:
          break
      }
    }
    arrPush(downloadList, list)
  }
  return downloadList
}

const addTasks = async(list: LX.Download.ListItem[]) => {
  const addMusicLocationType = appSetting['list.addMusicLocationType']

  await downloadTasksCreate(list.map(i => toRaw(i)), addMusicLocationType)

  if (addMusicLocationType === 'top') {
    arrUnshift(downloadList, list)
  } else {
    arrPush(downloadList, list)
  }
  window.app_event.downloadListUpdate()
}

const setStatusText = (downloadInfo: LX.Download.ListItem, text: string) => { // 设置状态文本
  downloadInfo.statusText = text
  throttleUpdateTask([downloadInfo])
}

const setUrl = (downloadInfo: LX.Download.ListItem, url: string) => {
  downloadInfo.metadata.url = url
  throttleUpdateTask([downloadInfo])
}

const updateFilePath = (downloadInfo: LX.Download.ListItem, filePath: string) => {
  downloadInfo.metadata.filePath = filePath
  throttleUpdateTask([downloadInfo])
}

const setProgress = (downloadInfo: LX.Download.ListItem, progress: LX.Download.ProgressInfo) => {
  downloadInfo.total = progress.total
  downloadInfo.downloaded = progress.downloaded
  downloadInfo.writeQueue = progress.writeQueue
  if (progress.progress == 100) {
    downloadInfo.speed = ''
    downloadInfo.progress = 99.99
    setStatusText(downloadInfo, window.i18n.t('download_status_write_queue', { num: progress.writeQueue }))
  } else {
    downloadInfo.speed = progress.speed
    downloadInfo.progress = progress.progress
  }
  throttleUpdateTask([downloadInfo])
}

const setStatus = (downloadInfo: LX.Download.ListItem, status: LX.Download.DownloadTaskStatus, statusText?: string) => { // 设置状态及状态文本
  if (statusText == null) {
    switch (status) {
      case DOWNLOAD_STATUS.RUN:
        statusText = window.i18n.t('download___status_running')
        break
      case DOWNLOAD_STATUS.WAITING:
        statusText = window.i18n.t('download___status_waiting')
        break
      case DOWNLOAD_STATUS.PAUSE:
        statusText = window.i18n.t('download___status_paused')
        break
      case DOWNLOAD_STATUS.ERROR:
        statusText = window.i18n.t('download___status_error')
        break
      case DOWNLOAD_STATUS.COMPLETED:
        statusText = window.i18n.t('download___status_completed')
        break
      default:
        statusText = ''
        break
    }
  }

  if (downloadInfo.statusText == statusText && downloadInfo.status == status) return

  if (status == DOWNLOAD_STATUS.COMPLETED) downloadInfo.isComplate = true
  downloadInfo.statusText = statusText
  downloadInfo.status = status
  throttleUpdateTask([downloadInfo])
}

// 修复 1.1.x版本 酷狗源歌词格式
const fixKgLyric = (lrc: string) => /\[00:\d\d:\d\d.\d+\]/.test(lrc) ? lrc.replace(/(?:\[00:(\d\d:\d\d.\d+\]))/gm, '[$1') : lrc

const isYtmMediaHost = (rawUrl?: string | null): boolean => {
  if (!rawUrl) return false
  try {
    const host = new URL(rawUrl).hostname.toLowerCase()
    return /(^|\.)(googlevideo\.com|youtube\.com|youtu\.be|ytimg\.com|ggpht\.com)$/.test(host) ||
      /^(?:lh\d+|yt\d+)\.googleusercontent\.com$/.test(host)
  } catch {
    return false
  }
}

const getProxy = (musicInfo?: LX.Music.MusicInfoOnline, targetUrl?: string | null) => {
  if (isYtmMediaHost(targetUrl) || (!targetUrl && musicInfo?.source === 'ytm')) {
    const ytmProxy = resolveLiveYtmProxy().lockedProxy
    return ytmProxy || undefined
  }
  return proxy.enable && proxy.host ? {
    host: proxy.host,
    port: parseInt(proxy.port || '80'),
  } : proxy.envProxy ? {
    host: proxy.envProxy.host,
    port: parseInt(proxy.envProxy.port || '80'),
  } : undefined
}
const getEffectiveQualityList = (): LX.QualityList => {
  const rawQualityList = toRaw(qualityList.value)
  return {
    ...rawQualityList,
    ytm: Array.isArray(rawQualityList.ytm) && rawQualityList.ytm.length ? rawQualityList.ytm : BUILTIN_YTM_QUALITIES,
  }
}

/**
 * 解析下载任务绑定的在线曲目：
 * - 已写入部分字节或已完成（downloaded > 0 || isComplate）时锁定任务已绑定的录音，避免中途换源导致新旧音频字节混写；
 * - 零进度（downloaded === 0）时跟随最新手动偏好版本。
 */
const getBoundDownloadTarget = (downloadInfo: LX.Download.ListItem): LX.Music.MusicInfoOnline => {
  if (downloadInfo.downloaded > 0 || downloadInfo.isComplate) {
    return getDownloadBoundMusicInfo(downloadInfo)
  }
  const original = downloadInfo.metadata.musicInfo
  if (hasGlobalManualVersionPref(original)) {
    const preferred = getPreferredMusicInfo(original)
    return preferred.source === 'local' ? original : preferred
  }
  return getDownloadBoundMusicInfo(downloadInfo)
}

/**
 * 设置歌曲meta信息
 * @param downloadInfo 下载任务信息
 */
const saveMeta = (downloadInfo: LX.Download.ListItem) => {
  if (downloadInfo.metadata.quality === 'ape') return
  const isUseOtherSource = appSetting['download.isUseOtherSource']
  const targetMusicInfo = getBoundDownloadTarget(downloadInfo)
  const tasks: [Promise<string | null>, Promise<LX.Player.LyricInfo | null>] = [
    appSetting['download.isEmbedPic']
      ? targetMusicInfo.meta.picUrl
        ? Promise.resolve(targetMusicInfo.meta.picUrl)
        : getPicUrl({ musicInfo: targetMusicInfo, isRefresh: false, allowToggleSource: isUseOtherSource }).catch(err => {
          console.log(err)
          return null
        })
      : Promise.resolve(null),
    appSetting['download.isEmbedLyric']
      ? getLyricInfo({
        musicInfo: targetMusicInfo,
        isRefresh: false,
        allowToggleSource: isUseOtherSource,
        preferNativeYtm: targetMusicInfo.source === 'ytm',
      }).catch(err => {
        console.log(err)
        return null
      })
      : Promise.resolve(null),
  ]
  void Promise.all(tasks).then(([imgUrl, lyrics]) => {
    const info = {
      filePath: downloadInfo.metadata.filePath,
      isEmbedLyricLx: appSetting['download.isEmbedLyricLx'],
      isEmbedLyricT: appSetting['download.isEmbedLyricT'],
      isEmbedLyricR: appSetting['download.isEmbedLyricR'],
      title: downloadInfo.metadata.musicInfo.name,
      artist: downloadInfo.metadata.musicInfo.singer?.replaceAll('、', ';'),
      album: downloadInfo.metadata.musicInfo.meta.albumName,
      APIC: imgUrl,
    }
    void window.lx.worker.download.writeMeta(info, lyrics ?? { lyric: '' }, getProxy(targetMusicInfo, imgUrl))
  })
}

/**
 * 保存歌词文件
 * @param downloadInfo 下载任务信息
 */
const downloadLyric = (downloadInfo: LX.Download.ListItem) => {
  if (!appSetting['download.isDownloadLrc']) return
  const targetMusicInfo = getBoundDownloadTarget(downloadInfo)
  void getLyricInfo({
    musicInfo: targetMusicInfo,
    isRefresh: false,
    allowToggleSource: appSetting['download.isUseOtherSource'],
    preferNativeYtm: targetMusicInfo.source === 'ytm',
  }).then(lrcs => {
    if (lrcs.lyric) {
      lrcs.lyric = fixKgLyric(lrcs.lyric)
      const info = {
        filePath: downloadInfo.metadata.filePath.substring(0, downloadInfo.metadata.filePath.lastIndexOf('.')) + '.lrc',
        format: appSetting['download.lrcFormat'],
        downloadLxlrc: appSetting['download.isDownloadLxLrc'],
        downloadTlrc: appSetting['download.isDownloadTLrc'],
        downloadRlrc: appSetting['download.isDownloadRLrc'],
      }
      void window.lx.worker.download.saveLrc(lrcs, info)
    }
  })
}

const syncDownloadExt = (downloadInfo: LX.Download.ListItem, resolvedSource?: LX.OnlineSource) => {
  if (!resolvedSource || downloadInfo.downloaded > 0) return
  const expectedExt = getExt(downloadInfo.metadata.quality, resolvedSource)
  if (downloadInfo.metadata.ext === expectedExt) return
  downloadInfo.metadata.ext = expectedExt
  const dotIdx = downloadInfo.metadata.fileName.lastIndexOf('.')
  if (dotIdx > 0) {
    downloadInfo.metadata.fileName = `${downloadInfo.metadata.fileName.slice(0, dotIdx)}.${expectedExt}`
  } else {
    downloadInfo.metadata.fileName = `${downloadInfo.metadata.fileName}.${expectedExt}`
  }
  throttleUpdateTask([downloadInfo])
}

const withDownloadBoundTarget = <T extends LX.Music.MusicInfoOnline>(
  item: T,
  boundTarget: LX.Music.MusicInfoOnline | null,
): T => {
  const nextBound = boundTarget != null && boundTarget.id !== item.id
    ? stripNestedVersionPreference(unwrapMusicInfo(boundTarget))
    : null
  const hasLegacyVersionMeta = 'toggleMusicInfo' in item.meta ||
    'manualVersionPinned' in item.meta ||
    'manualVersionUpdatedAt' in item.meta
  if (!hasLegacyVersionMeta && nextBound == null && !('downloadBoundMusicInfo' in item.meta)) {
    return item
  }
  const meta = { ...item.meta }
  delete meta.toggleMusicInfo
  delete meta.manualVersionPinned
  delete meta.manualVersionUpdatedAt
  if (nextBound) meta.downloadBoundMusicInfo = nextBound
  else delete meta.downloadBoundMusicInfo
  return {
    ...item,
    meta,
  }
}

const bindDownloadRecording = (downloadInfo: LX.Download.ListItem, resolvedMusicInfo?: LX.Music.MusicInfoOnline) => {
  if (!resolvedMusicInfo || downloadInfo.downloaded > 0) return
  const original = downloadInfo.metadata.musicInfo
  const nextBound = resolvedMusicInfo.id === original.id ? null : resolvedMusicInfo
  const currentBoundId = original.meta.downloadBoundMusicInfo?.id ?? null
  const nextBoundId = nextBound?.id ?? null
  const hasLegacyVersionMeta = 'toggleMusicInfo' in original.meta ||
    'manualVersionPinned' in original.meta ||
    'manualVersionUpdatedAt' in original.meta
  if (currentBoundId === nextBoundId && !hasLegacyVersionMeta) return
  downloadInfo.metadata.musicInfo = withDownloadBoundTarget(original, nextBound)
  throttleUpdateTask([downloadInfo])
}

const getTaskTargetPath = (downloadInfo: LX.Download.ListItem): string => {
  if (downloadInfo.metadata.filePath) return downloadInfo.metadata.filePath
  if (!downloadInfo.metadata.fileName) return ''
  const savePath = buildSavePath(downloadInfo)
  return typeof joinPath === 'function' ? joinPath(savePath, downloadInfo.metadata.fileName) : `${savePath}/${downloadInfo.metadata.fileName}`
}

const hasConflictingPath = (downloadInfo: LX.Download.ListItem, filePath: string): boolean => {
  if (!filePath) return false
  for (const [id, task] of runingTask) {
    if (id === downloadInfo.id) continue
    if (getTaskTargetPath(task) === filePath) return true
  }
  // 暂停且已有已写字节的同路径任务受保护，防止换扩展名后的零进度任务覆盖其半成品
  for (const task of downloadList) {
    if (task.id === downloadInfo.id) continue
    if (task.status === DOWNLOAD_STATUS.PAUSE && task.downloaded > 0 && getTaskTargetPath(task) === filePath) return true
  }
  return false
}

const getUrl = async(downloadInfo: LX.Download.ListItem, epoch: number, isRefresh: boolean = false) => {
  let resolvedMusicInfo: LX.Music.MusicInfoOnline | undefined
  let url: string
  if (downloadInfo.downloaded > 0) {
    // 已写入部分字节的任务仅刷新绑定录音自身地址，严禁跨曲换源向旧文件续写其他录音字节
    const bound = getDownloadBoundMusicInfo(downloadInfo)
    url = await getMusicUrl({
      musicInfo: bound,
      isRefresh,
      quality: downloadInfo.metadata.quality,
      allowToggleSource: false,
      allowBackupApi: appSetting['download.isUseOtherSource'],
      preferMp4: true,
      onResolvedMusicInfo: info => { resolvedMusicInfo = info },
    }).catch(() => '')
  } else {
    const original = downloadInfo.metadata.musicInfo
    const target = getBoundDownloadTarget(downloadInfo)
    const effectiveQuality = getMusicType(target, downloadInfo.metadata.quality, getEffectiveQualityList())
    if (effectiveQuality !== downloadInfo.metadata.quality && isTaskEpochCurrent(downloadInfo.id, epoch)) {
      downloadInfo.metadata.quality = effectiveQuality
      throttleUpdateTask([downloadInfo])
    }
    const useLegacyBound = !hasGlobalManualVersionPref(original) && target.id !== original.id
    url = await getVersionMusicUrl({
      musicInfo: useLegacyBound ? target : original,
      directPreview: useLegacyBound,
      isRefresh,
      quality: effectiveQuality,
      allowToggleSource: appSetting['download.isUseOtherSource'],
      preferMp4: true,
      onResolvedMusicInfo: info => { resolvedMusicInfo = info },
    }).catch(() => '')
  }
  if (!isTaskEpochCurrent(downloadInfo.id, epoch)) return ''
  if (url) {
    bindDownloadRecording(downloadInfo, resolvedMusicInfo)
    syncDownloadExt(downloadInfo, resolvedMusicInfo?.source)
  }
  return url
}
const handleRefreshUrl = (downloadInfo: LX.Download.ListItem) => {
  const epoch = bumpTaskEpoch(downloadInfo.id)
  setStatusText(downloadInfo, window.i18n.t('download_status_error_refresh_url'))
  void getUrl(downloadInfo, epoch, true)
    .then(url => {
      if (downloadInfo.status != DOWNLOAD_STATUS.RUN || !isTaskEpochCurrent(downloadInfo.id, epoch)) return
      if (!url) {
        handleError(downloadInfo, window.i18n.t('download_status_error_url_failed'), downloadInfo.downloaded > 0)
        return
      }
      const savePath = buildSavePath(downloadInfo)
      const filePath = joinPath(savePath, downloadInfo.metadata.fileName)
      if (hasConflictingPath(downloadInfo, filePath)) {
        handleError(downloadInfo, window.i18n.t('download_status_error_check_path_exist'), true)
        return
      }
      if (downloadInfo.metadata.filePath != filePath) updateFilePath(downloadInfo, filePath)
      setUrl(downloadInfo, url)
      void window.lx.worker.download.updateUrl(downloadInfo.id, url, {
        savePath,
        fileName: downloadInfo.metadata.fileName,
        proxy: getProxy(getBoundDownloadTarget(downloadInfo), url),
      })
    })
    .catch(err => {
      if (!isTaskEpochCurrent(downloadInfo.id, epoch)) return
      console.log(err)
      handleError(downloadInfo, err.message, downloadInfo.downloaded > 0)
    })
}
const handleError = (downloadInfo: LX.Download.ListItem, message?: string, preservePartialFile: boolean = false) => {
  setStatus(downloadInfo, DOWNLOAD_STATUS.ERROR, message)
  if (preservePartialFile && downloadInfo.downloaded > 0) {
    void window.lx.worker.download.pauseTask(downloadInfo.id)
  } else {
    void window.lx.worker.download.removeTask(downloadInfo.id)
  }
  runingTask.delete(downloadInfo.id)
  void checkStartTask()
}

const handleStartTask = async(downloadInfo: LX.Download.ListItem, epoch: number) => {
  const isExpiredYtmUrl = isYtmStreamUrlExpired(downloadInfo.metadata.url)
  if (!downloadInfo.metadata.url || downloadInfo.downloaded === 0 || isExpiredYtmUrl) {
    setStatusText(downloadInfo, window.i18n.t('download_status_url_getting'))
    const url = await getUrl(downloadInfo, epoch, isExpiredYtmUrl)
    if (downloadInfo.status != DOWNLOAD_STATUS.RUN || !isTaskEpochCurrent(downloadInfo.id, epoch)) return
    if (!url) {
      handleError(downloadInfo, window.i18n.t('download_status_error_url_failed'), downloadInfo.downloaded > 0)
      return
    }
    setUrl(downloadInfo, url)
  }

  const savePath = buildSavePath(downloadInfo)
  const filePath = joinPath(savePath, downloadInfo.metadata.fileName)
  if (hasConflictingPath(downloadInfo, filePath)) {
    handleError(downloadInfo, window.i18n.t('download_status_error_check_path_exist'), true)
    return
  }
  if (downloadInfo.metadata.filePath != filePath) updateFilePath(downloadInfo, filePath)

  setStatusText(downloadInfo, window.i18n.t('download_status_start'))

  await window.lx.worker.download.startTask(toRaw(downloadInfo), savePath, appSetting['download.skipExistFile'], proxyCallback((event: LX.Download.DownloadTaskActions) => {
    // console.log(event)
    switch (event.action) {
      case 'start':
        setStatus(downloadInfo, DOWNLOAD_STATUS.RUN)
        break
      case 'complete':
        downloadInfo.progress = 100
        saveMeta(downloadInfo)
        downloadLyric(downloadInfo)
        void window.lx.worker.download.removeTask(downloadInfo.id)
        runingTask.delete(downloadInfo.id)
        setStatus(downloadInfo, DOWNLOAD_STATUS.COMPLETED)
        void checkStartTask()
        break
      case 'refreshUrl':
        handleRefreshUrl(downloadInfo)
        break
      case 'statusText':
        setStatusText(downloadInfo, event.data)
        break
      case 'progress':
        setProgress(downloadInfo, event.data)
        break
      case 'error':
        handleError(downloadInfo, event.data.error
          ? window.i18n.t(event.data.error) + (event.data.message ?? '')
          : event.data.message,
        )
        break
      default:
        break
    }
  }), getProxy(getBoundDownloadTarget(downloadInfo), downloadInfo.metadata.url))
}
const startTask = async(downloadInfo: LX.Download.ListItem) => {
  const epoch = bumpTaskEpoch(downloadInfo.id)
  setStatus(downloadInfo, DOWNLOAD_STATUS.RUN)
  runingTask.set(downloadInfo.id, downloadInfo)
  void handleStartTask(downloadInfo, epoch)
}

const getStartTask = (list: LX.Download.ListItem[]): LX.Download.ListItem | null => {
  let downloadCount = 0
  const waitList = list.filter(item => {
    if (item.status == DOWNLOAD_STATUS.WAITING) return true
    if (item.status == DOWNLOAD_STATUS.RUN) ++downloadCount
    return false
  })
  // console.log(downloadCount, waitList)
  return downloadCount < appSetting['download.maxDownloadNum'] ? waitList.shift() ?? null : null
}

const checkStartTask = async() => {
  if (runingTask.size >= appSetting['download.maxDownloadNum']) return
  let result = getStartTask(downloadList)
  // console.log(result)
  while (result) {
    await startTask(result)
    result = getStartTask(downloadList)
  }
}

/**
 * 过滤重复任务
 * @param list
 */
const filterTask = (list: LX.Download.ListItem[]) => {
  const idSet = new Set<string>()
  const activePathSet = new Set<string>()
  for (const item of downloadList) {
    idSet.add(item.id)
    if (item.status === DOWNLOAD_STATUS.RUN || item.status === DOWNLOAD_STATUS.WAITING) {
      const targetPath = getTaskTargetPath(item)
      if (targetPath) activePathSet.add(targetPath)
    }
  }
  return list.filter(item => {
    const targetPath = getTaskTargetPath(item)
    if (idSet.has(item.id) || (targetPath && activePathSet.has(targetPath))) return false
    markRaw(item.metadata)
    idSet.add(item.id)
    if (targetPath) activePathSet.add(targetPath)
    return true
  })
}
/**
 * 创建下载任务
 * @param list 要下载的歌曲
 * @param quality 下载音质
 */
export const createDownloadTasks = async(list: LX.Music.MusicInfoOnline[], quality: LX.Quality, listId?: string) => {
  const downloadable = list.filter(item => canDirectDownload(item))
  if (!downloadable.length) return
  const effectiveQualityList = getEffectiveQualityList()
  const rawDownloadable = (unwrapMusicInfos(downloadable) as LX.Music.MusicInfoOnline[]).map(item => {
    const preferred = getPreferredMusicInfo(item)
    return withDownloadBoundTarget(item, preferred.id !== item.id && preferred.source !== 'local' ? preferred : null)
  })
  const tasks = filterTask(await window.lx.worker.download.createDownloadTasks(rawDownloadable, quality,
    appSetting['download.fileName'],
    effectiveQualityList, listId),
  )

  if (tasks.length) await addTasks(tasks)
  void checkStartTask()
}

/**
 * 开始下载任务
 * @param list
 */
export const startDownloadTasks = async(list: LX.Download.ListItem[]) => {
  for (const downloadInfo of list) {
    switch (downloadInfo.status) {
      case DOWNLOAD_STATUS.PAUSE:
      case DOWNLOAD_STATUS.ERROR:
        if (runingTask.size < appSetting['download.maxDownloadNum']) void startTask(downloadInfo)
        else setStatus(downloadInfo, DOWNLOAD_STATUS.WAITING)
      default:
        break
    }
  }
  void checkStartTask()
}

/**
 * 暂停下载任务
 * @param list
 */
export const pauseDownloadTasks = async(list: LX.Download.ListItem[]) => {
  for (const downloadInfo of list) {
    switch (downloadInfo.status) {
      case DOWNLOAD_STATUS.RUN:
        bumpTaskEpoch(downloadInfo.id)
        void window.lx.worker.download.pauseTask(downloadInfo.id)
        runingTask.delete(downloadInfo.id)
      case DOWNLOAD_STATUS.WAITING:
      case DOWNLOAD_STATUS.ERROR:
        setStatus(downloadInfo, DOWNLOAD_STATUS.PAUSE)
      default:
        break
    }
  }
  void checkStartTask()
}

/**
 * 移除下载任务
 * @param ids 要移除的任务Id
 */
export const removeDownloadTasks = async(ids: string[]) => {
  await downloadTasksRemove(ids)

  const idsSet = new Set<string>(ids)
  for (const id of idsSet) taskOpEpoch.delete(id)
  const newList = downloadList.filter(task => {
    if (runingTask.has(task.id)) {
      void window.lx.worker.download.removeTask(task.id)
      runingTask.delete(task.id)
    }
    return !idsSet.has(task.id)
  })
  downloadList.splice(0, downloadList.length)
  arrPush(downloadList, newList)


  void checkStartTask()
  window.app_event.downloadListUpdate()
}
