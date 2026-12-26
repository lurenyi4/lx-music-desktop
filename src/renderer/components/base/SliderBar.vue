<template>
  <div
    :class="[$style.sliderContent, { [$style.disabled]: disabled }, className]"
    role="slider"
    :tabindex="disabled ? -1 : 0"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="value"
    :aria-disabled="disabled ? 'true' : null"
    :aria-label="ariaLabel || null"
    @keydown="handleKeydown"
  >
    <div :class="[$style.slider]">
      <div ref="dom_sliderBar" :class="$style.sliderBar" :style="{ transform: `scaleX(${(value - min) / (max - min) || 0})` }" />
    </div>
    <div :class="$style.sliderMask" @mousedown="handleSliderMsDown" />
  </div>
</template>

<script>
import { ref, onBeforeUnmount } from '@common/utils/vueTools'
// import { player as eventPlayerNames } from '@renderer/event/names'

export default {
  props: {
    className: {
      type: String,
      default: '',
    },
    value: {
      type: Number,
      required: true,
    },
    min: {
      type: Number,
      required: true,
    },
    max: {
      type: Number,
      required: true,
    },
    step: {
      type: Number,
      default: 1,
    },
    disabled: {
      type: Boolean,
      default: false,
    },
    ariaLabel: {
      type: String,
      default: '',
    },
  },
  emits: ['change'],
  setup(props, { emit }) {
    const sliderEvent = {
      isMsDown: false,
      msDownX: 0,
      msDownRatio: 0,
    }
    const dom_sliderBar = ref(null)

    const clampValue = val => {
      if (val < props.min) return props.min
      if (val > props.max) return props.max
      return val
    }
    const getSteppedValue = val => {
      const step = props.step > 0 ? props.step : 1
      const stepped = Math.round((val - props.min) / step) * step + props.min
      return clampValue(Number(stepped.toFixed(10)))
    }
    const getSliderWidth = () => dom_sliderBar.value?.clientWidth || 0
    const getRange = () => props.max - props.min
    const emitSteppedValue = rawValue => {
      const value = getSteppedValue(rawValue)
      emit('change', value)
      return value
    }

    const handleSliderMsDown = event => {
      if (props.disabled) return
      const width = getSliderWidth()
      if (!width) return

      sliderEvent.isMsDown = true
      sliderEvent.msDownX = event.clientX

      const rawValue = (event.offsetX / width) * getRange() + props.min
      const value = emitSteppedValue(rawValue)
      sliderEvent.msDownRatio = getRange() === 0 ? 0 : (value - props.min) / getRange()
    }
    const handleSliderMsUp = () => {
      sliderEvent.isMsDown = false
    }
    const handleSliderMsMove = event => {
      if (!sliderEvent.isMsDown || props.disabled) return
      const width = getSliderWidth()
      if (!width) return

      const ratio = sliderEvent.msDownRatio + (event.clientX - sliderEvent.msDownX) / width
      const rawValue = ratio * getRange() + props.min
      emitSteppedValue(rawValue)
    }

    const handleKeydown = event => {
      if (props.disabled) return
      const step = props.step > 0 ? props.step : 1
      let nextValue
      switch (event.key) {
        case 'ArrowLeft':
        case 'ArrowDown':
          nextValue = props.value - step
          break
        case 'ArrowRight':
        case 'ArrowUp':
          nextValue = props.value + step
          break
        case 'PageDown':
          nextValue = props.value - step * 5
          break
        case 'PageUp':
          nextValue = props.value + step * 5
          break
        case 'Home':
          nextValue = props.min
          break
        case 'End':
          nextValue = props.max
          break
        default:
          return
      }
      event.preventDefault()
      const stepped = getSteppedValue(nextValue)
      if (stepped !== props.value) emit('change', stepped)
    }

    document.addEventListener('mousemove', handleSliderMsMove)
    document.addEventListener('mouseup', handleSliderMsUp)
    onBeforeUnmount(() => {
      document.removeEventListener('mousemove', handleSliderMsMove)
      document.removeEventListener('mouseup', handleSliderMsUp)
    })

    return {
      handleSliderMsDown,
      handleKeydown,
      dom_sliderBar,
    }
  },
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.sliderContent {
  flex: none;
  position: relative;
  width: 100px;
  padding: 5px 0;
  // margin-right: 10px;
  display: flex;
  align-items: center;
  opacity: .5;
  outline: none;
  transition: opacity @transition-normal;
  &:hover, &:focus-visible {
    opacity: 1;
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
    border-radius: var(--ui-radius-sm);
  }
  &.disabled {
    opacity: .3;
    .sliderMask {
      cursor: default;
    }
  }
}

.slider {
  // cursor: pointer;
  width: 100%;
  height: 5px;
  border-radius: 20px;
  overflow: hidden;
  transition: @transition-normal;
  transition-property: background-color, opacity;
  background-color: var(--color-primary-alpha-700);
  // background-color: #f5f5f5;
  position: relative;
  // border-radius: @radius-progress-border;
}

// .muted {
//   opacity: .5;
// }

.sliderBar {
  position: absolute;
  left: 0;
  top: 0;
  transform: scaleX(0);
  transform-origin: 0;
  transition-property: transform;
  transition-timing-function: ease;
  width: 100%;
  height: 100%;
  // border-radius: @radius-progress-border;
  transition-duration: 0.2s;
  background-color: var(--color-button-font);
  box-shadow: 0 0 2px rgba(0, 0, 0, 0.2);
}

.sliderMask {
  position: absolute;
  top: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}

</style>
