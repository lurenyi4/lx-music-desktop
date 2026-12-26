import { isDomesticOnlineSource } from '@common/constants'

/** Upper bound allowing safe monotonic +1 increments across restarts and clock skews. */
export const MAX_MANUAL_VERSION_TS = Number.MAX_SAFE_INTEGER - 1_000_000

export interface ManualVersionRecord {
  readonly toggleMusicInfo: LX.Music.MusicInfoOnline | null
  readonly updatedAt: number
}

export interface ManualVersionPrefsPayload {
  readonly version: 1
  readonly records: Record<string, ManualVersionRecord>
}

export const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export const isValidManualVersionTimestamp = (value: unknown): value is number => {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_MANUAL_VERSION_TS
}

export const hasExplicitVersionPreference = (music: LX.Music.MusicInfo | null | undefined): boolean => {
  if (!music?.meta) return false
  if (music.meta.toggleMusicInfo != null) {
    return isValidOnlineVersionTarget(music.id, music.meta.toggleMusicInfo)
  }
  return music.meta.manualVersionPinned === true
}

export const getVersionUpdatedAt = (music: LX.Music.MusicInfo | null | undefined): number => {
  const ts = music?.meta?.manualVersionUpdatedAt
  return isValidManualVersionTimestamp(ts) ? ts : 0
}

export const stripNestedVersionPreference = <T extends LX.Music.MusicInfoOnline>(selected: T): T => {
  const meta = { ...selected.meta }
  delete meta.toggleMusicInfo
  delete meta.manualVersionPinned
  delete meta.manualVersionUpdatedAt
  delete meta.downloadBoundMusicInfo
  return { ...selected, meta }
}

export const stripDownloadBinding = <T extends LX.Music.MusicInfo>(music: T): T => {
  if (!music?.meta || !('downloadBoundMusicInfo' in music.meta)) return music
  const meta = { ...music.meta }
  delete meta.downloadBoundMusicInfo
  return { ...music, meta }
}

export const isValidOnlineVersionTarget = (originalId: string, candidate: unknown): candidate is LX.Music.MusicInfoOnline => {
  if (!isPlainObject(candidate)) return false
  if (typeof candidate.id !== 'string' || !candidate.id.length || candidate.id === originalId) return false
  if (typeof candidate.name !== 'string' || typeof candidate.singer !== 'string') return false
  if (candidate.source !== 'ytm' && !isDomesticOnlineSource(candidate.source)) return false
  if (!isPlainObject(candidate.meta)) return false
  if (typeof candidate.meta.songId !== 'string' && typeof candidate.meta.songId !== 'number') return false
  if (!Array.isArray(candidate.meta.qualitys)) return false
  if (!isPlainObject(candidate.meta._qualitys)) return false
  return true
}

/** Shared strict record decoder for disk hydration and remote sync reconciliation. */
export const decodeManualVersionRecord = (originalId: string, raw: unknown): ManualVersionRecord | null => {
  if (typeof originalId !== 'string' || !originalId.length) return null
  if (!isPlainObject(raw)) return null
  if (!isValidManualVersionTimestamp(raw.updatedAt)) return null
  if (raw.toggleMusicInfo === null) {
    return {
      toggleMusicInfo: null,
      updatedAt: raw.updatedAt,
    }
  }
  if (!isValidOnlineVersionTarget(originalId, raw.toggleMusicInfo)) return null
  return {
    toggleMusicInfo: stripNestedVersionPreference(raw.toggleMusicInfo),
    updatedAt: raw.updatedAt,
  }
}

/** Deterministic cross-device comparator: newer timestamp wins; equal timestamp breaks ties by target id. */
export const compareManualVersionChoice = (
  a: { readonly toggleMusicInfo?: LX.Music.MusicInfoOnline | null, readonly updatedAt: number },
  b: { readonly toggleMusicInfo?: LX.Music.MusicInfoOnline | null, readonly updatedAt: number },
): number => {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt - b.updatedAt
  const aKey = a.toggleMusicInfo?.id ?? ''
  const bKey = b.toggleMusicInfo?.id ?? ''
  if (aKey === bKey) return 0
  return aKey > bKey ? 1 : -1
}

export const applyVersionPreferenceFrom = <T extends LX.Music.MusicInfo>(target: T, source: LX.Music.MusicInfo): T => {
  const meta = { ...target.meta }
  if (source.meta.toggleMusicInfo !== undefined) {
    meta.toggleMusicInfo = source.meta.toggleMusicInfo == null
      ? null
      : stripNestedVersionPreference(source.meta.toggleMusicInfo)
  } else {
    delete meta.toggleMusicInfo
  }
  if (source.meta.manualVersionPinned !== undefined) {
    meta.manualVersionPinned = source.meta.manualVersionPinned
  } else {
    delete meta.manualVersionPinned
  }
  if (isValidManualVersionTimestamp(source.meta.manualVersionUpdatedAt)) {
    meta.manualVersionUpdatedAt = source.meta.manualVersionUpdatedAt
  } else {
    delete meta.manualVersionUpdatedAt
  }
  return { ...target, meta }
}

/** Merge persisted version preference from an existing DB row onto an incoming update/refresh row. */
export const mergeVersionPreferenceItem = <T extends LX.Music.MusicInfo>(incoming: T, existing: LX.Music.MusicInfo | undefined): T => {
  if (!existing || !hasExplicitVersionPreference(existing)) return incoming
  if (hasExplicitVersionPreference(incoming)) {
    const cmp = compareManualVersionChoice(
      { toggleMusicInfo: incoming.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(incoming) },
      { toggleMusicInfo: existing.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(existing) },
    )
    if (cmp >= 0) return incoming
  }
  return applyVersionPreferenceFrom(incoming, existing)
}

/**
 * Resolve a live remote list_music_update against an existing row:
 * older baseline clients spread `...original.meta` when confirming restore/switch,
 * reusing the existing `manualVersionUpdatedAt`. Advance the timestamp strictly above
 * `existingTs` so the explicit remote change wins consistently in SQLite and global prefs.
 */
export const resolveRemoteVersionUpdate = <T extends LX.Music.MusicInfo>(incoming: T, existing: LX.Music.MusicInfo | undefined): T => {
  if (
    existing &&
    incoming.meta?.manualVersionPinned === true &&
    existing.meta?.manualVersionPinned === true
  ) {
    const incomingTs = getVersionUpdatedAt(incoming)
    const existingTs = getVersionUpdatedAt(existing)
    const incomingTargetId = incoming.meta.toggleMusicInfo?.id ?? null
    const existingTargetId = existing.meta.toggleMusicInfo?.id ?? null
    if (incomingTs > 0 && incomingTs === existingTs && incomingTargetId !== existingTargetId) {
      const nextTs = Math.min(MAX_MANUAL_VERSION_TS, existingTs + 1)
      return {
        ...incoming,
        meta: {
          ...incoming.meta,
          manualVersionUpdatedAt: nextTs,
        },
      }
    }
  }
  return mergeVersionPreferenceItem(incoming, existing)
}

const buildSortedManualVersionPayload = (
  recordsMap: Record<string, ManualVersionRecord>,
): ManualVersionPrefsPayload => {
  const records: Record<string, ManualVersionRecord> = {}
  for (const id of Object.keys(recordsMap).sort()) {
    records[id] = recordsMap[id]
  }
  return { version: 1, records }
}

/** Normalize raw disk/network payload into deterministic sorted-key ManualVersionPrefsPayload for MD5 parity. */
export const normalizeManualVersionPrefsPayload = (raw: unknown): ManualVersionPrefsPayload => {
  const records: Record<string, ManualVersionRecord> = {}
  if (isPlainObject(raw) && raw.version === 1 && isPlainObject(raw.records)) {
    for (const [id, entry] of Object.entries(raw.records)) {
      const decoded = decodeManualVersionRecord(id, entry)
      if (decoded) records[id] = decoded
    }
  }
  return buildSortedManualVersionPayload(records)
}

/** Monotonically merge two ManualVersionPrefsPayload objects (newer timestamp / tie-break wins). */
export const mergeManualVersionPrefsPayloads = (
  existingRaw: unknown,
  incomingRaw: unknown,
): { payload: ManualVersionPrefsPayload, changed: boolean, updates: Map<string, ManualVersionRecord> } => {
  const normalizedExisting = normalizeManualVersionPrefsPayload(existingRaw)
  const records: Record<string, ManualVersionRecord> = { ...normalizedExisting.records }
  const updates = new Map<string, ManualVersionRecord>()
  if (isPlainObject(incomingRaw) && incomingRaw.version === 1 && isPlainObject(incomingRaw.records)) {
    for (const [id, entry] of Object.entries(incomingRaw.records)) {
      const decoded = decodeManualVersionRecord(id, entry)
      if (!decoded) continue
      const current = records[id]
      if (!current || compareManualVersionChoice(decoded, current) > 0) {
        records[id] = decoded
        updates.set(id, decoded)
      }
    }
  }
  return {
    payload: buildSortedManualVersionPayload(records),
    changed: updates.size > 0,
    updates,
  }
}

/** Merge explicit pinned rows into an existing persisted ManualVersionPrefsPayload (pure, shared by main & tests). */
export const mergeManualVersionPrefsPayload = (
  existingRaw: unknown,
  musicInfos: readonly LX.Music.MusicInfo[],
): { payload: ManualVersionPrefsPayload, changed: boolean } => {
  const records: Record<string, ManualVersionRecord> = { ...normalizeManualVersionPrefsPayload(existingRaw).records }
  let changed = false
  for (const item of musicInfos) {
    if (!item || item.meta?.manualVersionPinned !== true) continue
    const decoded = decodeManualVersionRecord(item.id, {
      toggleMusicInfo: item.meta.toggleMusicInfo ?? null,
      updatedAt: item.meta.manualVersionUpdatedAt,
    })
    if (!decoded) continue
    const current = records[item.id]
    if (!current || compareManualVersionChoice(decoded, current) > 0) {
      records[item.id] = decoded
      changed = true
    }
  }
  return {
    payload: buildSortedManualVersionPayload(records),
    changed,
  }
}

/** Preserve existing manual/legacy version preferences by song id across a full-list refresh. */
export const mergeVersionPreferences = <T extends LX.Music.MusicInfo>(
  incomingList: T[],
  existingList: readonly LX.Music.MusicInfo[],
): T[] => {
  const existingById = new Map<string, LX.Music.MusicInfo>()
  for (const item of existingList) {
    if (hasExplicitVersionPreference(item)) existingById.set(item.id, item)
  }
  if (!existingById.size) return incomingList
  return incomingList.map(item => mergeVersionPreferenceItem(item, existingById.get(item.id)))
}
