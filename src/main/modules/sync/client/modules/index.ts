import * as list from './list'
import * as dislike from './dislike'
import * as userApi from './userApi'
import * as setting from './setting'
import * as manualVersion from './manualVersion'
// export * as theme from './theme'


export const callObj = Object.assign({},
  list.handler,
  dislike.handler,
  userApi.handler,
  setting.handler,
  manualVersion.handler,
)


export const modules = {
  list,
  dislike,
  userApi,
  setting,
  manualVersion,
}

export const featureVersion = {
  list: 1,
  dislike: 1,
  userApi: 1,
  setting: 1,
  manualVersion: 1,
} as const
