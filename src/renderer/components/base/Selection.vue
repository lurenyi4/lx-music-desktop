<template>
  <div class="content" :class="[$style.select, show ? $style.active : '']">
    <button
      ref="dom_btn"
      type="button"
      class="label-content"
      :class="$style.label"
      aria-haspopup="listbox"
      :aria-expanded="show"
      :aria-controls="listboxId"
      :aria-labelledby="ariaLabelledby ? `${ariaLabelledby} ${labelId}` : null"
      @click="handleToggle"
      @keydown="handleBtnKeydown"
    >
      <span :id="labelId" class="label">{{ label }}</span>
      <span class="icon" :class="$style.icon" aria-hidden="true">
        <svg version="1.1" xmlns="http://www.w3.org/2000/svg" xlink="http://www.w3.org/1999/xlink" height="100%" viewBox="0 0 451.847 451.847" space="preserve">
          <use xlink:href="#icon-down" />
        </svg>
      </span>
    </button>
    <ul
      v-if="show"
      :id="listboxId"
      ref="dom_list"
      role="listbox"
      :aria-labelledby="ariaLabelledby || null"
      class="selection-list scroll"
      :class="$style.list"
      :style="listStyles"
      @keydown="handleListKeydown"
    >
      <li
        v-for="(item, index) in list"
        :key="index"
        role="option"
        tabindex="-1"
        :aria-selected="(itemKey ? item[itemKey] : item) == modelValue"
        :class="[$style.listItem, (itemKey ? item[itemKey] : item) == modelValue ? $style.active : null]"
        :aria-label="itemName ? item[itemName] : item"
        @click="handleClick(item)"
      >
        {{ itemName ? item[itemName] : item }}
      </li>
    </ul>
  </div>
</template>

<script>
let selectionUid = 0

export default {
  props: {
    list: {
      type: Array,
      default() {
        return []
      },
    },
    modelValue: {
      type: [String, Number],
      required: true,
    },
    itemName: {
      type: String,
      default: '',
    },
    itemKey: {
      type: String,
      default: '',
    },
    ariaLabelledby: {
      type: String,
      default: '',
    },
  },
  emits: ['update:modelValue', 'change'],
  data() {
    const uid = ++selectionUid
    return {
      listboxId: `selection-listbox-${uid}`,
      labelId: `selection-label-${uid}`,
      show: false,
      hideTimer: null,
      listStyles: {
        transform: 'scaleY(0) translateY(0)',
      },
    }
  },
  computed: {
    activeIndex() {
      if (this.modelValue == null) return -1
      if (!this.itemKey && !this.itemName) return this.list.indexOf(this.modelValue)
      return this.list.findIndex(l => (this.itemKey ? l[this.itemKey] : l) == this.modelValue)
    },
    label() {
      if (this.modelValue == null) return ''
      if (!this.itemName) return this.modelValue
      const item = this.list[this.activeIndex]
      if (!item) return ''
      return item[this.itemName]
    },
  },
  mounted() {
    document.addEventListener('click', this.handleHide, true)
  },
  beforeUnmount() {
    document.removeEventListener('click', this.handleHide, true)
    if (this.hideTimer) {
      clearTimeout(this.hideTimer)
      this.hideTimer = null
    }
  },
  methods: {
    closeList(restoreFocus = false) {
      if (!this.show) return
      if (this.hideTimer) {
        clearTimeout(this.hideTimer)
        this.hideTimer = null
      }
      this.listStyles.transform = 'scaleY(0) translateY(0)'
      if (restoreFocus) this.$refs.dom_btn?.focus()
      this.hideTimer = setTimeout(() => {
        this.hideTimer = null
        this.show = false
      }, 50)
    },
    handleHide(e) {
      if (!this.show) return
      // if (e && e.target.parentNode != this.$refs.dom_list && this.show) return this.show = false
      if (e && (e.target == this.$refs.dom_btn || this.$refs.dom_btn?.contains(e.target))) return
      this.closeList(false)
    },
    handleClick(item) {
      // console.log(this.modelValue)
      if (item === this.modelValue) return
      this.$emit('update:modelValue', this.itemKey ? item[this.itemKey] : item)
      this.$emit('change', item)
    },
    handleToggle() {
      if (this.show) {
        this.closeList(false)
      } else {
        this.handleShow(false)
      }
    },
    handleShow(shouldFocus = false, targetIndex = null) {
      if (this.hideTimer) {
        clearTimeout(this.hideTimer)
        this.hideTimer = null
      }
      this.show = true
      void this.$nextTick(() => {
        if (!this.$refs.dom_list) return
        this.listStyles.transform = `scaleY(1) translateY(${this.handleGetOffset()}px)`

        const idx = targetIndex ?? this.activeIndex
        const targetItem = this.$refs.dom_list.children[idx] || this.$refs.dom_list.children[0]
        if (targetItem) {
          this.$refs.dom_list.scrollTop = targetItem.offsetTop - this.$refs.dom_list.clientHeight * 0.38
          if (shouldFocus) targetItem.focus()
        }
      })
    },
    focusOption(index) {
      const optionEl = this.$refs.dom_list?.children[index]
      if (!optionEl) return
      optionEl.focus()
      if (typeof optionEl.scrollIntoView === 'function') {
        optionEl.scrollIntoView({ block: 'nearest' })
      }
    },
    handleBtnKeydown(event) {
      switch (event.key) {
        case 'Enter':
        case ' ':
          event.preventDefault()
          if (this.show) {
            this.closeList(true)
          } else {
            this.handleShow(true)
          }
          break
        case 'ArrowDown':
          event.preventDefault()
          if (!this.show) {
            this.handleShow(true, this.activeIndex >= 0 ? this.activeIndex : 0)
          } else {
            this.focusOption(this.activeIndex >= 0 ? this.activeIndex : 0)
          }
          break
        case 'ArrowUp':
          event.preventDefault()
          if (!this.show) {
            this.handleShow(true, this.activeIndex >= 0 ? this.activeIndex : Math.max(this.list.length - 1, 0))
          } else {
            this.focusOption(this.activeIndex >= 0 ? this.activeIndex : Math.max(this.list.length - 1, 0))
          }
          break
        case 'Escape':
          if (this.show) {
            event.preventDefault()
            event.stopPropagation()
            this.closeList(true)
          }
          break
      }
    },
    handleListKeydown(event) {
      const len = this.list.length
      if (!len) {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          this.closeList(true)
        }
        return
      }
      const options = Array.from(this.$refs.dom_list?.children || [])
      const current = options.indexOf(document.activeElement)

      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault()
          this.focusOption(current < 0 ? 0 : Math.min(current + 1, len - 1))
          break
        case 'ArrowUp':
          event.preventDefault()
          this.focusOption(current < 0 ? len - 1 : Math.max(current - 1, 0))
          break
        case 'Home':
          event.preventDefault()
          this.focusOption(0)
          break
        case 'End':
          event.preventDefault()
          this.focusOption(len - 1)
          break
        case 'Enter':
        case ' ':
          event.preventDefault()
          event.stopPropagation()
          if (current >= 0 && current < len) {
            this.handleClick(this.list[current])
          }
          this.closeList(true)
          break
        case 'Escape':
          event.preventDefault()
          event.stopPropagation()
          this.closeList(true)
          break
        case 'Tab':
          this.closeList(false)
          break
      }
    },
    handleGetOffset() {
      const listHeight = this.$refs.dom_list.clientHeight
      const dom_select = this.$refs.dom_list.offsetParent
      const dom_container = dom_select?.offsetParent
      if (!dom_container) return 0
      const containerHeight = dom_container.clientHeight
      if (containerHeight < listHeight) return 0
      const offsetHeight = (dom_container.scrollTop + containerHeight) - (dom_select.offsetTop + listHeight)
      if (offsetHeight > 0) return 0
      return offsetHeight - 5
    },
  },
}
</script>


<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

@selection-height: 28px;

.select {
  display: inline-block;
  font-size: 12px;
  position: relative;
  width: var(--selection-width, 300px);

  &.active {
    .label {
      background-color: var(--color-button-background);
    }
    .list {
      opacity: 1;
    }
    .icon {
      svg{
        transform: rotate(180deg);
      }
    }
  }
}

.label {
  width: 100%;
  border: none;
  margin: 0;
  font-size: inherit;
  text-align: left;
  outline: none;
  background-color: var(--color-button-background);
  padding: 0 10px;
  transition: background-color @transition-normal;
  height: @selection-height;
  // line-height: 27px;
  line-height: 1.5;
  box-sizing: border-box;
  color: var(--color-button-font);
  border-radius: @form-radius;
  cursor: pointer;
  display: flex;
  align-items: center;

  > :global(.label) {
    flex: auto;
    .mixin-ellipsis-1();
  }
  .icon {
    flex: none;
    margin-left: 7px;
    line-height: 0;
    svg {
      width: 1em;
      transition: transform .2s ease;
      transform: rotate(0);
    }
  }

  &:hover {
    background-color: var(--color-button-background-hover);
  }
  &:active {
    background-color: var(--color-button-background-active);
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }
}

.list {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  background-color: var(--color-content-background);
  opacity: 0;
  transform: scaleY(0) translateY(0);
  transform-origin: 0 (@selection-height / 2) 0;
  transition: .25s ease;
  transition-property: transform, opacity;
  z-index: 10;
  border-radius: @form-radius;
  box-shadow: 0 0 4px rgba(0, 0, 0, .15);
  overflow: auto;
  max-height: 200px;
}
.listItem {
  cursor: pointer;
  padding: 0 10px;
  line-height: @selection-height;
  // color: var(--color-button-font);
  outline: none;
  transition: background-color @transition-normal;
  background-color: transparent;
  box-sizing: border-box;
  .mixin-ellipsis-1();

  &:hover, &:focus-visible {
    background-color: var(--color-button-background-hover);
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: -2px;
  }
  &:active {
    background-color: var(--color-button-background-active);
  }
  &.active {
    color: var(--color-button-font);
  }
}


</style>
