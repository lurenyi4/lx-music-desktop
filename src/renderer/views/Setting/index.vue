<template>
  <div :class="$style.main">
    <div :class="$style.toc">
      <div :class="$style.tocSearch">
        <svg :class="$style.tocSearchIcon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          ref="dom_search_input"
          v-model="searchQuery"
          type="text"
          :class="$style.tocSearchInput"
          :placeholder="$t('setting__toc_search_placeholder')"
          :aria-label="$t('setting__toc_search_placeholder')"
          ignore-tip
          @keydown.esc.stop="clearSearch"
          @keydown.enter="handleSearchEnter"
        >
        <button
          v-if="searchQuery"
          type="button"
          :class="$style.tocSearchClear"
          :aria-label="$t('setting__toc_search_clear')"
          @click="clearSearch"
        >
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <div class="scroll" :class="$style.tocListWrap">
        <ul v-if="filteredTocList.length" :class="$style.tocList" role="tablist" aria-orientation="vertical">
          <li v-for="h2 in filteredTocList" :key="h2.id" :class="$style.tocListItem" role="presentation">
            <button
              type="button"
              :class="[$style.tocH2, {[$style.active]: avtiveComponentName == h2.id }]"
              role="tab" :aria-selected="avtiveComponentName == h2.id"
              :aria-label="h2.title" ignore-tip @click="toggleTab(h2.id)"
            >
              <transition name="list-active">
                <svg-icon v-if="avtiveComponentName == h2.id" name="angle-right-solid" :class="$style.activeIcon" />
              </transition>
              {{ h2.title }}
            </button>
          </li>
        </ul>
        <p v-else :class="$style.tocEmpty">{{ $t('setting__toc_search_empty') }}</p>
      </div>
    </div>
    <div ref="dom_content_ref" class="scroll" :class="$style.setting">
      <dl>
        <component :is="avtiveComponentName" />
        <!-- <SettingBasic />
        <SettingPlay />
        <SettingPlayDetail />
        <SettingDesktopLyric />
        <SettingSearch />
        <SettingList />
        <SettingDownload />
        <SettingSync />
        <SettingHotKey />
        <SettingNetwork />
        <SettingOdc />
        <SettingBackup />
        <SettingOther />
        <SettingUpdate />
        <SettingAbout /> -->
      </dl>
    </div>
  </div>
</template>

<script>
import { ref, computed, nextTick, watch } from '@common/utils/vueTools'
// import { currentStting } from './setting'
import { useI18n } from '@renderer/plugins/i18n'
import { useRoute } from '@common/utils/vueRouter'

import SettingBasic from './components/SettingBasic.vue'
import SettingPlay from './components/SettingPlay.vue'
import SettingPlayDetail from './components/SettingPlayDetail.vue'
import SettingDesktopLyric from './components/SettingDesktopLyric.vue'
import SettingSearch from './components/SettingSearch.vue'
import SettingList from './components/SettingList.vue'
import SettingDownload from './components/SettingDownload.vue'
import SettingSync from './components/SettingSync/index.vue'
import SettingOpenAPI from './components/SettingOpenAPI.vue'
import SettingAi from './components/SettingAi.vue'
import SettingHotKey from './components/SettingHotKey.vue'
import SettingNetwork from './components/SettingNetwork.vue'
import SettingOdc from './components/SettingOdc.vue'
import SettingBackup from './components/SettingBackup.vue'
import SettingOther from './components/SettingOther.vue'
import SettingUpdate from './components/SettingUpdate.vue'
import SettingAbout from './components/SettingAbout.vue'

const SECTION_PREFIXES = {
  SettingBasic: { include: ['setting__basic'], exclude: ['setting__basic_sourcename'] },
  SettingPlay: { include: ['setting__play'], exclude: ['setting__play_detail'] },
  SettingPlayDetail: { include: ['setting__play_detail'] },
  SettingDesktopLyric: { include: ['setting__desktop_lyric', 'desktop_lyric__'] },
  SettingSearch: { include: ['setting__search'] },
  SettingList: { include: ['setting__list', 'setting__basic_sourcename'] },
  SettingDownload: { include: ['setting__download'] },
  SettingHotKey: { include: ['setting__hot_key'] },
  SettingSync: { include: ['setting__sync'] },
  SettingOpenAPI: { include: ['setting__open_api'] },
  SettingAi: { include: ['setting__ai', 'setting__recommend', 'setting__ytm'] },
  SettingNetwork: { include: ['setting__network'] },
  SettingOdc: { include: ['setting__odc'] },
  SettingBackup: { include: ['setting__backup'] },
  SettingOther: { include: ['setting__other'] },
  SettingUpdate: { include: ['setting__update'] },
  SettingAbout: { include: ['setting__about', 'setting__click_open'] },
}

export default {
  name: 'Setting',
  components: {
    SettingBasic,
    SettingPlay,
    SettingPlayDetail,
    SettingDesktopLyric,
    SettingSearch,
    SettingList,
    SettingDownload,
    SettingSync,
    SettingOpenAPI,
    SettingAi,
    SettingHotKey,
    SettingNetwork,
    SettingOdc,
    SettingBackup,
    SettingOther,
    SettingUpdate,
    SettingAbout,
  },
  setup() {
    const t = useI18n()
    const route = useRoute()

    const dom_content_ref = ref(null)
    const dom_search_input = ref(null)
    const searchQuery = ref('')

    const tocList = computed(() => {
      const base = [
        { id: 'SettingBasic', title: t('setting__basic') },
        { id: 'SettingPlay', title: t('setting__play') },
        { id: 'SettingPlayDetail', title: t('setting__play_detail') },
        { id: 'SettingDesktopLyric', title: t('setting__desktop_lyric') },
        { id: 'SettingSearch', title: t('setting__search') },
        { id: 'SettingList', title: t('setting__list') },
        { id: 'SettingDownload', title: t('setting__download') },
        { id: 'SettingHotKey', title: t('setting__hot_key') },
        { id: 'SettingSync', title: t('setting__sync') },
        { id: 'SettingOpenAPI', title: t('setting__open_api') },
        { id: 'SettingAi', title: t('setting__ai') },
        { id: 'SettingNetwork', title: t('setting__network') },
        { id: 'SettingOdc', title: t('setting__odc') },
        { id: 'SettingBackup', title: t('setting__backup') },
        { id: 'SettingOther', title: t('setting__other') },
        { id: 'SettingUpdate', title: t('setting__update') },
        { id: 'SettingAbout', title: t('setting__about') },
      ]
      const dict = window.i18n?.message ?? {}
      const entries = Object.entries(dict)
      return base.map(item => {
        const rule = SECTION_PREFIXES[item.id]
        const texts = [item.title]
        if (rule) {
          for (const [key, val] of entries) {
            if (typeof val !== 'string') continue
            if (rule.exclude?.some(prefix => key.startsWith(prefix))) continue
            if (rule.include.some(prefix => key.startsWith(prefix))) {
              texts.push(val)
            }
          }
        }
        return {
          ...item,
          searchText: texts.join(' ').toLowerCase(),
        }
      })
    })

    const filteredTocList = computed(() => {
      const q = searchQuery.value.trim().toLowerCase()
      if (!q) return tocList.value
      const terms = q.split(/\s+/).filter(Boolean)
      return tocList.value.filter(item => terms.every(term => item.searchText.includes(term)))
    })

    const avtiveComponentName = ref(route.query.name && tocList.value.some(t => t.id == route.query.name)
      ? route.query.name
      : tocList.value[0].id)

    watch(() => route.query.name, (name) => {
      if (name && tocList.value.some(t => t.id == name)) {
        avtiveComponentName.value = name
      }
    })

    watch(filteredTocList, (list) => {
      if (!searchQuery.value.trim()) return
      if (list.length && !list.some(item => item.id == avtiveComponentName.value)) {
        avtiveComponentName.value = list[0].id
      }
    })

    const toggleTab = id => {
      avtiveComponentName.value = id
      void nextTick(() => {
        dom_content_ref.value?.scrollTo({
          top: 0,
          behavior: 'smooth',
        })
      })
    }

    const clearSearch = () => {
      searchQuery.value = ''
      dom_search_input.value?.focus()
    }

    const handleSearchEnter = (event) => {
      if (event.isComposing || event.keyCode === 229) return
      if (filteredTocList.value.length) {
        toggleTab(filteredTocList.value[0].id)
      }
    }

    return {
      tocList,
      filteredTocList,
      searchQuery,
      avtiveComponentName,
      dom_content_ref,
      dom_search_input,
      toggleTab,
      clearSearch,
      handleSearchEnter,
    }
  },
  // mounted() {
  //   this.initTOC()
  // },
  // methods: {
  //   initTOC() {
  //     const list = this.$refs.dom_setting_list.children
  //     const toc = []
  //     let prevTitle
  //     for (const item of list) {
  //       if (item.tagName == 'DT') {
  //         prevTitle = {
  //           title: item.innerText.replace(/[（(].+?[)）]/, ''),
  //           id: item.getAttribute('id'),
  //           dom: item,
  //           children: [],
  //         }
  //         toc.push(prevTitle)
  //         continue
  //       }
  //       const h3 = item.querySelector('h3')
  //       if (h3) {
  //         prevTitle.children.push({
  //           title: h3.innerText.replace(/[（(].+?[)）]/, ''),
  //           id: h3.getAttribute('id'),
  //           dom: h3,
  //         })
  //       }
  //     }
  //     console.log(toc)
  //     this.toc.list = toc
  //   },
  //   handleListScroll(event) {
  //     // console.log(event.target.scrollTop)
  //   },
  // },
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.main {
  display: flex;
  flex-flow: row nowrap;
  height: 100%;
}

.toc {
  flex: 0 0 18%;
  min-width: 156px;
  display: flex;
  flex-flow: column nowrap;
  overflow: hidden;
  padding: 8px;
  box-sizing: border-box;
  border-right: 1px solid var(--ui-border-subtle);
}
.tocSearch {
  flex: none;
  position: relative;
  display: flex;
  align-items: center;
  margin-bottom: 8px;
}
.tocSearchIcon {
  position: absolute;
  left: 8px;
  color: var(--color-font-label);
  pointer-events: none;
}
.tocSearchInput {
  width: 100%;
  box-sizing: border-box;
  padding: 5px 24px 5px 26px;
  border: 1px solid var(--ui-border-subtle);
  border-radius: var(--ui-radius-sm);
  background-color: var(--ui-surface-hover);
  color: var(--color-font);
  font-size: 12px;
  line-height: 1.4;
  outline: none;
  transition: border-color @transition-fast, background-color @transition-fast, box-shadow @transition-fast;
  &:hover {
    border-color: var(--ui-border-strong);
  }
  &:focus {
    background-color: var(--color-content-background);
    border-color: var(--ui-primary-border-soft);
    box-shadow: 0 0 0 2px var(--ui-surface-active);
  }
}
.tocSearchClear {
  position: absolute;
  right: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--color-font-label);
  cursor: pointer;
  transition: background-color @transition-fast, color @transition-fast;
  &:hover,
  &:focus-visible {
    background-color: var(--ui-surface-hover);
    color: var(--color-font);
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
}
.tocListWrap {
  flex: auto;
  min-height: 0;
  overflow-y: auto;
}
.tocEmpty {
  padding: 14px 8px;
  font-size: 12px;
  color: var(--color-font-label);
  text-align: center;
}
.tocH2 {
  display: block;
  width: 100%;
  box-sizing: border-box;
  border: none;
  background: transparent;
  text-align: left;
  font-family: inherit;
  font-weight: 400;
  line-height: 1.5;
  .mixin-ellipsis-1();
  font-size: 13px;
  color: var(--color-font);
  padding: 8px 12px;
  margin-bottom: 2px;
  border-radius: var(--ui-radius-sm);
  transition: background-color @transition-fast, color @transition-fast;

  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: -2px;
  }
  &:not(.active) {
    cursor: pointer;
    &:hover {
      background-color: var(--ui-surface-hover);
    }
  }
  &.active {
    color: var(--color-primary);
    font-weight: 600;
    background-color: var(--ui-surface-active);
  }
}
.activeIcon {
  height: .9em;
  width: .9em;
  margin-left: -0.45em;
  vertical-align: -0.05em;
}
// .tocH3 {
//   font-size: 13px;
//   opacity: .8;
// }

// .tocList {
//   .tocList {
//     // padding-left: 15px;
//   }
// }
// .tocSubListItem {
//   padding-top: 10px;
// }

.setting {
  padding: 0 15px 15px;
  font-size: 14px;
  box-sizing: border-box;
  overflow-y: auto;
  height: 100%;
  position: relative;
  width: 100%;

  :global {
    dt {
      border-left: 5px solid var(--color-primary-alpha-700);
      padding: 3px 7px;
      margin: 15px 0;

      + dd h3 {
        margin-top: 0;
      }
    }

    dd {
      // margin-left: 15px;
      // font-size: 13px;
      > div {
        padding: 0 15px;
      }

    }
    h3 {
      font-size: 12px;
      margin: 25px 0 15px;
    }
    .p {
      padding: 3px 0;
      line-height: 1.3;
      .btn {
        + .btn {
          margin-left: 10px;
        }
      }
    }

    .help-btn {
      padding: 0;
      margin: 0 0.4em;
      border: none;
      background: none;
      color: var(--color-button-font);
      cursor: pointer;
      transition: opacity 0.2s ease;
      &:hover {
        opacity: 0.7;
      }
    }
    .help-icon {
      margin: 0 0.4em;
    }
  }
}

// .btn-content {
//   display: inline-block;
//   transition: @transition-theme;
//   transition-property: opacity, transform;
//   opacity: 1;
//   transform: scale(1);

//   &.hide {
//     opacity: 0;
//     transform: scale(0);
//   }
// }


// :global(dt):target, :global(h3):target {
//   animation: highlight 1s ease;
// }

// @keyframes highlight {
//   from { background: yellow; }
//   to { background: transparent; }
// }

</style>

