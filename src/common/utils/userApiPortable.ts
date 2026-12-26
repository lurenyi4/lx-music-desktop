import zlib from 'node:zlib'
import { normalizeApiSourceBackups } from '@common/userApi'

export interface PortableUserApiItem {
  id: string
  hash: string
  name: string
  description: string
  version: string
  author: string
  homepage: string
  allowShowUpdateAlert: boolean
  script: string
}

export interface PortableUserApiSelection {
  primaryHash: string | null
  backupHashes: string[]
}

export interface PortableUserApiSyncData {
  apis: PortableUserApiItem[]
  primaryHash: string | null
  backupHashes: string[]
}

export const BUILTIN_YTM_API_ID = 'ytm_builtin'

/** 兼容桌面端 `gz_<base64>` 压缩存储格式与原始 JS 文本。 */
export const decodePortableUserApiScript = (rawScript: unknown): string => {
  if (typeof rawScript !== 'string' || !rawScript) return ''
  if (rawScript.startsWith('gz_')) {
    try {
      const b64 = rawScript.substring(3)
      const buf = Buffer.from(b64, 'base64')
      return zlib.inflateSync(buf).toString('utf8')
    } catch {
      return ''
    }
  }
  return rawScript
}

export const buildPortableUserApiItems = (
  items: Array<LX.UserApi.UserApiInfo & { script: string }>,
  hashFn: (text: string) => string,
): PortableUserApiItem[] => {
  const byHash = new Map<string, PortableUserApiItem>()
  for (const item of items) {
    const script = decodePortableUserApiScript(item.script)
    if (!script) continue
    const hash = hashFn(script)
    if (byHash.has(hash)) continue
    byHash.set(hash, {
      id: item.id,
      hash,
      name: item.name ?? '',
      description: item.description ?? '',
      version: item.version ?? '',
      author: item.author ?? '',
      homepage: item.homepage ?? '',
      allowShowUpdateAlert: item.allowShowUpdateAlert ?? true,
      script,
    })
  }
  return Array.from(byHash.values()).sort((a, b) => a.hash.localeCompare(b.hash))
}

export const buildPortableUserApiSyncData = (
  items: Array<LX.UserApi.UserApiInfo & { script: string }>,
  primaryId: string,
  backupIds: string[],
  hashFn: (text: string) => string,
): PortableUserApiSyncData => {
  const apis = buildPortableUserApiItems(items, hashFn)
  const idToHash = new Map<string, string>()
  for (const item of items) {
    const script = decodePortableUserApiScript(item.script)
    if (!script) continue
    idToHash.set(item.id, hashFn(script))
  }
  const primaryHash = primaryId === BUILTIN_YTM_API_ID
    ? BUILTIN_YTM_API_ID
    : (idToHash.get(primaryId) ?? null)
  const normalizedBackups = normalizeApiSourceBackups(primaryId, backupIds)
  const backupHashes = [...new Set(
    normalizedBackups
      .map(id => idToHash.get(id))
      .filter((h): h is string => Boolean(h && h !== primaryHash)),
  )]
  return {
    apis,
    primaryHash,
    backupHashes,
  }
}

/** 根据跨端 script hash 映射回本地已安装脚本的 id（或 ytm_builtin）。 */
export const remapApiSelectionToLocal = (
  localItems: Array<LX.UserApi.UserApiInfo & { script: string }>,
  selection: PortableUserApiSelection,
  hashFn: (text: string) => string,
): { apiSource?: string, apiSourceBackups: string[] } => {
  const hashToLocalId = new Map<string, string>()
  for (const item of localItems) {
    const script = decodePortableUserApiScript(item.script)
    if (!script) continue
    const hash = hashFn(script)
    if (!hashToLocalId.has(hash)) hashToLocalId.set(hash, item.id)
  }
  let apiSource: string | undefined
  if (selection.primaryHash === BUILTIN_YTM_API_ID) {
    apiSource = BUILTIN_YTM_API_ID
  } else if (selection.primaryHash && hashToLocalId.has(selection.primaryHash)) {
    apiSource = hashToLocalId.get(selection.primaryHash)
  }
  const backupIds = (Array.isArray(selection.backupHashes) ? selection.backupHashes : [])
    .map(h => hashToLocalId.get(h))
    .filter((id): id is string => Boolean(id))
  return {
    apiSource,
    apiSourceBackups: normalizeApiSourceBackups(apiSource ?? '', backupIds),
  }
}

/** 合并服务端与远端两份 PortableUserApiSyncData（按 script hash 去重并排序）。 */
export const mergePortableUserApiSyncData = (
  localData: PortableUserApiSyncData,
  remoteData: PortableUserApiSyncData,
  hashFn: (text: string) => string,
): PortableUserApiSyncData => {
  const mergedMap = new Map<string, PortableUserApiItem>()
  const addItems = (list: PortableUserApiItem[]) => {
    for (const item of list) {
      const script = decodePortableUserApiScript(item.script)
      if (!script) continue
      const hash = hashFn(script)
      if (mergedMap.has(hash)) continue
      mergedMap.set(hash, {
        id: item.id,
        hash,
        name: item.name ?? '',
        description: item.description ?? '',
        version: item.version ?? '',
        author: item.author ?? '',
        homepage: item.homepage ?? '',
        allowShowUpdateAlert: item.allowShowUpdateAlert ?? true,
        script,
      })
    }
  }
  addItems(Array.isArray(localData.apis) ? localData.apis : [])
  addItems(Array.isArray(remoteData.apis) ? remoteData.apis : [])
  const apis = Array.from(mergedMap.values()).sort((a, b) => a.hash.localeCompare(b.hash))

  const isKnownHash = (hash: string | null | undefined): hash is string =>
    typeof hash === 'string' && (hash === BUILTIN_YTM_API_ID || mergedMap.has(hash))

  const primaryHash = isKnownHash(localData.primaryHash)
    ? localData.primaryHash
    : (isKnownHash(remoteData.primaryHash) ? remoteData.primaryHash : null)

  const backupHashes: string[] = []
  const seenBackups = new Set<string>()
  for (const hash of [
    ...(Array.isArray(localData.backupHashes) ? localData.backupHashes : []),
    ...(Array.isArray(remoteData.backupHashes) ? remoteData.backupHashes : []),
  ]) {
    if (!hash || hash === primaryHash || !mergedMap.has(hash) || seenBackups.has(hash)) continue
    seenBackups.add(hash)
    backupHashes.push(hash)
  }

  return {
    apis,
    primaryHash,
    backupHashes,
  }
}
