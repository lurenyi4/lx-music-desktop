<template>
  <ul ref="dom_list" :class="[$style.list, $style[align]]" role="tablist">
    <li
      v-for="(item, index) in list"
      :key="item[itemKey]"
      :class="[$style.listItem, { [$style.active]: modelValue == item[itemKey] }]"
      :tabindex="index === activeIndex ? 0 : -1"
      role="tab"
      :aria-label="item[itemLabel]"
      ignore-tip
      :aria-selected="modelValue == item[itemKey]"
      @click="handleToggle(item[itemKey])"
      @keydown="handleKeydown($event, index)"
    >
      <span :class="$style.label">{{ item[itemLabel] }}</span>
    </li>
  </ul>
</template>

<script>
import { computed, ref } from '@common/utils/vueTools'

export default {
  props: {
    list: {
      type: Array,
      default() {
        return []
      },
    },
    align: {
      type: String,
      default: 'left',
    },
    itemKey: {
      type: String,
      default: 'id',
    },
    itemLabel: {
      type: String,
      default: 'label',
    },
    modelValue: {
      type: [String, Number],
      default: '',
    },
  },
  emits: ['update:modelValue', 'change'],
  setup(props, { emit }) {
    const dom_list = ref(null)

    const activeIndex = computed(() => {
      const idx = props.list.findIndex(item => props.modelValue == item[props.itemKey])
      return idx >= 0 ? idx : (props.list.length > 0 ? 0 : -1)
    })

    const handleToggle = id => {
      if (id == props.modelValue) return
      emit('update:modelValue', id)
      emit('change', id)
    }

    const focusTab = index => {
      const tabEl = dom_list.value?.children[index]
      if (tabEl) tabEl.focus()
    }

    const handleKeydown = (event, index) => {
      const len = props.list.length
      if (!len) return

      let nextIndex = -1
      switch (event.key) {
        case 'ArrowLeft':
          nextIndex = (index - 1 + len) % len
          break
        case 'ArrowRight':
          nextIndex = (index + 1) % len
          break
        case 'Home':
          nextIndex = 0
          break
        case 'End':
          nextIndex = len - 1
          break
        case 'Enter':
        case ' ':
          event.preventDefault()
          handleToggle(props.list[index][props.itemKey])
          return
        default:
          return
      }

      event.preventDefault()
      const nextItem = props.list[nextIndex]
      if (!nextItem) return
      handleToggle(nextItem[props.itemKey])
      focusTab(nextIndex)
    }

    return {
      dom_list,
      activeIndex,
      handleToggle,
      handleKeydown,
    }
  },
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.list {
  display: flex;
  flex-flow: row nowrap;
  font-size: 12.5px;
  gap: 4px;
  padding: 6px 14px;
  align-items: center;
  overflow-x: auto;
  scrollbar-width: none;
  &::-webkit-scrollbar {
    display: none;
  }

  &.left {
    justify-content: flex-start;
  }
  &.center {
    justify-content: center;
  }
  &.right {
    justify-content: flex-end;
  }
}
.listItem {
  display: block;
  flex: none;
  cursor: pointer;
  border-radius: var(--ui-radius-pill);
  color: var(--color-font-label);
  outline: none;
  transition: color @transition-fast, background-color @transition-fast;

  &:hover {
    color: var(--color-font);
    background-color: var(--ui-surface-hover);
  }

  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }

  &.active {
    color: var(--color-primary);
    font-weight: 600;
    background-color: var(--ui-surface-active);
    cursor: default;

    >.label {
      &:after {
        opacity: 0;
      }
    }
  }
}

.label {
  display: block;
  position: relative;
  padding: 5px 10px;
  white-space: nowrap;
  &:after {
    .mixin-after();
    left: 14px;
    bottom: 2px;
    width: calc(100% - 28px);
    height: 2px;
    border-radius: 20px;
    opacity: 0;
    background-color: var(--color-primary);
    transition: opacity @transition-fast;
  }
}
</style>
