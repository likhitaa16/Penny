import { useEffect, useRef } from 'react'

export type Scene = 'home' | 'focus' | 'care' | 'break' | 'reward'

interface Props {
  scene: Scene
  progress?: number
  startedAt?: number
  pancake?: boolean
  balance?: number
}

const width = 320
const height = 108
const ink = '#262832'
const charcoal = '#363642'
const snow = '#fffaf7'
const pink = '#f38bb7'
const gold = '#ffcf65'

const blend = (from: number, to: number, amount: number) => from + (to - from) * amount
const smooth = (value: number) => {
  const p = Math.max(0, Math.min(1, value))
  return p * p * (3 - 2 * p)
}

function scenePainter(ctx: CanvasRenderingContext2D) {
  function box(color: string, x: number, y: number, w: number, h: number) {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  }

  function iceberg(x: number, y: number, span: number, flat = false) {
    box(ink, x, y + 4, span, 12)
    box(ink, x + 6, y, span - 12, 20)
    box('#f6fcff', x + 6, y + 2, span - 12, 6)
    box('#d4f2fa', x + 2, y + 7, span - 4, 7)
    box('#8dcce4', x + 8, y + 14, span - 16, 4)
    if (!flat) {
      box(ink, x + 16, y + 18, span - 36, 9)
      box('#83badb', x + 18, y + 17, span - 40, 8)
      box('#5597bd', x + 28, y + 25, span - 62, 5)
      box('#e4f9ff', x + 16, y + 10, 18, 3)
      box('#739ec9', x + span - 42, y + 18, 22, 4)
    }
  }

  function igloo(x: number, y: number, night: boolean) {
    if (night) box('#315879', x - 6, y + 10, 51, 19)
    box(ink, x, y + 11, 39, 18)
    box(ink, x + 5, y + 5, 29, 10)
    box(ink, x + 12, y, 15, 7)
    box('#e6f7ff', x + 12, y + 2, 15, 5)
    box('#c8e9f6', x + 7, y + 7, 25, 9)
    box('#9ccbe5', x + 2, y + 13, 35, 14)
    box('#edfaff', x + 5, y + 13, 29, 4)
    box('#edfbff', x + 5, y + 21, 12, 2)
    box('#83b0d3', x + 12, y + 8, 2, 10)
    box('#83b0d3', x + 27, y + 10, 2, 7)
    box(ink, x + 19, y + 17, 11, 12)
    box(night ? '#ffd884' : '#426d8a', x + 22, y + 19, 5, 8)
    box(gold, x + 33, y + 26, 4, 2)
    box('#ef9e42', x + 39, y + 28, 4, 2)
  }

  function penny(x: number, y: number, angle = 0, stroke = 0, scale = 1) {
    ctx.save()
    ctx.translate(Math.round(x), Math.round(y))
    ctx.rotate(angle)
    ctx.scale(scale, scale)
    box(ink, -8, -19, 16, 28)
    box(ink, -12, -15, 24, 18)
    box(ink, -10, -5, 21, 13)
    box(charcoal, -8, -16, 15, 20)
    box(snow, -5, -13, 13, 18)
    box(snow, -3, 3, 9, 4)
    box(ink, 3, -10, 2, 3)
    box('#fff', 3, -10, 1, 1)
    box(pink, 0, -6, 4, 2)
    box('#f8ae60', 6, -5, 7, 3)
    box('#c77644', 7, -2, 4, 1)
    box(ink, -10, -5 + stroke, 7, 9)
    box(charcoal, -9, -4 + stroke, 5, 6)
    box('#60606b', -9, -4 + stroke, 2, 2)
    box('#e89a54', -8, 8, 6, 3)
    box('#e89a54', 2, 8 - stroke / 2, 6, 3)
    box(ink, -10, -24, 6, 7)
    box(ink, -1, -24, 6, 7)
    box(pink, -9, -23, 4, 5)
    box(pink, 0, -23, 4, 5)
    box('#d95091', -5, -22, 5, 4)
    box('#ffbad9', -8, -23, 2, 2)
    ctx.restore()
  }

  function coin(x: number, y: number) {
    box(ink, x - 4, y - 5, 8, 10)
    box(ink, x - 5, y - 3, 10, 6)
    box(gold, x - 3, y - 4, 6, 8)
    box('#ed9c45', x + 1, y - 3, 2, 7)
    box('#fff0a1', x - 2, y - 2, 2, 3)
  }

  function frozenCoin(progress: number, t: number) {
    const x = 267
    const y = 27
    const level = Math.ceil(22 * Math.min(1, Math.max(0, progress)))
    box('#397c9e', x - 11, y + 12, 23, 2)
    if (level) {
      box('#21465e', x - 12, y + 10 - level, 23, level + 2)
      box('#9ce6f8', x - 10, y + 11 - level, 16, level)
      box('#52accf', x + 6, y + 10 - level, 4, level)
      box('#e0faff', x - 8, y + 7 - level, 17, 3)
      box('#c5f2fa', x - 11, y + 10 - level, 19, 2)
      box('#c1f4ff', x - 8, y + 13 - level, 3, Math.max(0, level - 4))
    }
    coin(x - 1, y + 4)
    if (level) box('#e0faff', x - 9, y + 9 - Math.round(level / 2), 2, 3)
    if (progress < .98 && level) box('#91e0f0', x + 10, y + 13 + Math.floor(t * 10) % 8, 2, 3)
  }

  function surface(night: boolean, t: number) {
    box(night ? '#11233e' : '#a8e5f2', 0, 0, width, height)
    box(night ? '#203855' : '#cef1f7', 0, 36, width, 27)
    if (night) {
      for (let i = 0; i < 28; i++) box('#c8eaf1', i * 43 % width, 3 + i * 19 % 41, i % 6 === 0 ? 2 : 1, 1)
      box('#eaf4df', 272, 8, 10, 10)
      box('#eaf4df', 270, 10, 14, 6)
      box('#11233e', 277, 6, 9, 8)
      for (let x = 0; x < width; x += 4) {
        const y = 14 + Math.round(Math.sin(x / 37 + t / 3) * 6 + x / 15)
        box('#296f76', x, y, 4, 11)
        box('#51b6a3', x, y + 2, 4, 3)
        box('#80d5ba', x, y + 3, 4, 1)
      }
    } else {
      for (const [origin, y] of [[28, 22], [119, 12], [220, 25], [283, 13]]) {
        const x = (origin + t * 3) % (width + 36) - 18
        box('#f6fcff', x, y, 28, 6)
        box('#f6fcff', x + 7, y - 4, 14, 5)
        box('#d9f6fb', x + 2, y + 6, 24, 2)
      }
    }
    box(night ? '#224b72' : '#56acd0', 0, 64, width, 44)
    box(night ? '#173a5e' : '#418db6', 0, 84, width, 24)
    for (let i = 0; i < 14; i++) box(night ? '#32688a' : '#8ed3e5', (i * 29 + t * 5) % width, 69 + i * 13 % 30, 8, 2)
  }

  function depths(night: boolean, t: number) {
    box(night ? '#10203d' : '#327fb0', 0, 0, width, height)
    for (let i = 0; i < 7; i++) {
      const y = (i * 18 - t * 12 % 126 + 126) % 126 - 18
      box((night ? ['#142b48', '#1a3655'] : ['#3d95bd', '#4ba7ca'])[i % 2], 0, y, width, 8)
    }
    for (let i = 0; i < 5; i++) {
      const drift = t * 12 % 34
      for (let j = 0; j < 16; j++) box(night ? '#1d4261' : '#6cbeda', i * 72 - j * 3, j * 8 - drift, 4, 7)
    }
    for (let i = 0; i < 21; i++) {
      const y = (i * 23 - t * (10 + i % 4) % 116 + 116) % 116
      box(night ? '#356a82' : '#a1ebf6', (i * 37) % width, y, 2 + i % 2, 2)
    }
    for (let i = 0; i < 5; i++) {
      const x = (i * 71 + t * (17 + i)) % 350 - 18
      const y = 55 + i * 11 % 42
      box(night ? '#507294' : '#faad78', x, y, 11, 4)
      box(night ? '#507294' : '#faad78', x - 3, y - 1, 3, 6)
      box(ink, x + 8, y + 1, 1, 1)
    }
    if (!night) return
    for (let y = 0; y < height; y += 6) {
      const edge = 7 + Math.round(Math.sin((y + t * 8) / 18) * 5 + y / 10)
      box('#0c1930', 0, y, edge, 6)
      box('#0c1930', width - edge - 6, y, edge + 6, 6)
      box('#254664', edge, y, 2, 5)
    }
    for (let i = 0; i < 3; i++) {
      const x = 50 + i * 91
      const y = (92 + i * 17 - t * 5 % 95 + 95) % 95
      const pulse = Math.sin(t * 2 + i) > 0
      box(pulse ? '#2c5375' : '#234467', x - 4, y - 3, 20, 18)
      box('#6e81cd', x, y, 12, 5)
      box(pulse ? '#cfffe6' : '#9df2dd', x + 2, y + 1, 8, 4)
      for (let j = 0; j < 3; j++) box('#7eccd3', x + 2 + j * 3, y + 6, 1, 5 + (j % 2) + Number(pulse))
    }
  }

  function stage(night: boolean, t: number, small = false) {
    surface(night, t)
    iceberg(small ? 108 : 32, small ? 68 : 60, small ? 105 : 255, small)
    if (!small) igloo(233, 32, night)
  }

  function collector(balance: number, x: number, y: number) {
    const label = String(balance)
    box(ink, x, y, label.length * 6 + 15, 12)
    coin(x + 6, y + 6)
    ctx.fillStyle = '#fffaf7'
    ctx.font = 'bold 9px monospace'
    ctx.textBaseline = 'top'
    ctx.fillText(label, x + 13, y + 2)
  }

  function burst(x: number, y: number, age: number, count: number) {
    if (age < 0 || age > 1.05) return
    const colors = [gold, pink, '#a3ecd5', '#eefbff']
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count
      const speed = 21 + i % 4 * 13
      const dx = Math.cos(angle) * speed * age
      const dy = Math.sin(angle) * speed * age + 27 * age ** 2
      const size = age < .65 ? 3 : 2
      box(colors[i % colors.length], x + dx, y + dy, size, i % 3 ? size : size + 2)
      if (i % 4 === 0 && age < .55) {
        box('#fff7d8', x + dx - 2, y + dy + 1, size + 4, 1)
      }
    }
  }

  return (scene: Scene, night: boolean, time: number, progress: number, pancake: boolean, reduced: boolean, balance: number) => {
    const t = reduced ? 0 : time
    if (scene === 'focus') {
      depths(night, t)
      const descent = reduced ? 1 : smooth((t - .65) / 1.1)
      if (descent < 1) {
        ctx.save()
        ctx.translate(0, -Math.round(descent * height))
        stage(night, t)
        ctx.restore()
      }
      const slide = smooth(t / .95)
      const swim = reduced ? 1 : smooth((t - 1) / 1.4)
      const stroke = Math.sin(t * 8) * 3 * swim
      penny(blend(124 + slide * 157, 143 + Math.sin(t * 1.4) * 10, swim),
        blend(49 + descent * 23, 58 + Math.sin(t * 3) * 4, swim),
        blend(slide * Math.PI / 2, Math.PI * 2 / 3, swim) + stroke * .015, stroke)
      if (!reduced && t > .65 && t < 1.25) {
        for (let i = 0; i < 5; i++) {
          box('#d3f7f5', 240 + i * 8, 69 - (t - .65) * (25 + i * 8), 3, 2)
        }
      }
      penny(296, 28, 0, 0, .65)
      frozenCoin(progress, t)
      return
    }

    const small = scene === 'break' && pancake
    stage(night, t, small)
    if (scene === 'reward') {
      const landed = reduced || t >= 2.55
      collector(landed ? balance : Math.max(0, balance - 1), 273, 42)
      if (landed) {
        coin(268, 59)
        burst(256, 49, t - 2.55, 19)
        if (t >= 2.68 && t <= 3.56) {
          const peek = Math.sin((t - 2.68) / .88 * Math.PI)
          penny(256, 59 - 10 * peek, 0, 0, .42)
        }
        box('#fff3bd', 276, 49, 2, 7)
        box('#fff3bd', 274, 51, 6, 2)
        return
      }
      const flight = Math.min(1, t / 1.2)
      const slide = smooth((t - 1.2) / 1.02)
      const entering = smooth((t - 2.22) / .33)
      const x = blend(78 + 60 * flight + 92 * slide, 257, entering)
      const hop = t >= 1.25 && t < 1.83 ? Math.sin((t - 1.25) / .58 * Math.PI) * 10 : 0
      const y = blend(78 - 30 * flight - Math.sin(flight * Math.PI) * 40 - hop, 56, entering)
      penny(x, y, blend(-.2 * Math.sin(flight * Math.PI), Math.PI / 2, slide), Math.sin(t * 14), blend(1.13, .16, entering))
      burst(116, 19, t - .64, 16)
      burst(165, 60, t - 1.25, 9)
      if (t < .65) {
        coin(116, blend(1, 15, (t / .65) ** 2))
      } else {
        coin(x + 6 * (1 - entering), y - 7 * (1 - entering))
      }
      return
    }

    penny(small ? 155 : 124, (small ? 58 : 49) + Math.sin(t * 2.2),
      small ? Math.PI / 3 : Math.sin(t * 1.8) * .025, Math.sin(t * 2.2))
  }
}

export function PixelScene({ scene, progress = 1, startedAt, pancake = false, balance = 0 }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const values = useRef({ progress, balance })
  useEffect(() => { values.current = { progress, balance } }, [progress, balance])

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = false
    const paint = scenePainter(ctx)
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const origin = startedAt ?? Date.now()
    let frame: number
    let previousFrame = -1
    function draw() {
      const now = Date.now()
      const elapsed = Math.max(0, now - origin)
      const step = Math.floor(elapsed / 32)
      if (step !== previousFrame) {
        previousFrame = step
        const hour = new Date(now).getHours()
        paint(scene, hour < 7 || hour >= 19, elapsed / 1000, values.current.progress,
          pancake, motion.matches, values.current.balance)
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [scene, startedAt, pancake])

  return <canvas ref={canvas} width={width} height={height} className="pixel-scene" aria-hidden="true" />
}
