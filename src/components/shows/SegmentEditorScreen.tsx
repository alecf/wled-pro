import { Circle, Palette } from 'lucide-react'
import { useState } from 'react'
import { ColorPicker } from '@/components/common/ColorPicker'
import { ColorSwatch } from '@/components/common/ColorSwatch'
import { EffectFlagBadges } from '@/components/common/FlagBadge'
import { PageHeader } from '@/components/common/PageHeader'
import { PaletteColorStrip } from '@/components/common/PaletteColorStrip'
import { EffectParameterControls } from '@/components/effects/EffectParameterControls'
import { ScreenContainer } from '@/components/layout/ScreenContainer'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import type { Effect } from '@/lib/effects'
import { cn } from '@/lib/utils'
import type { PaletteWithColors, Segment, SegmentColor } from '@/types/wled'

/** WLED keeps up to 32 characters of a segment name (64 on newer firmware) */
const SEGMENT_NAME_MAX_LENGTH = 32

interface SegmentEditorScreenProps {
  segment: Segment
  /** The segment's display label (its name, a matching global segment's, or "Segment N") */
  title: string
  /** Name shown in the empty name field (e.g. the matching global segment's name) */
  namePlaceholder?: string
  effects: Effect[]
  palettes: PaletteWithColors[]
  /** The segment has a settable white channel (`hasWhiteChannel`), so colors get a White slider */
  hasWhite?: boolean
  onUpdate: (updates: Partial<Segment>) => void
  onBack: () => void
}

export function SegmentEditorScreen({
  segment,
  title,
  namePlaceholder,
  effects,
  palettes,
  hasWhite = false,
  onUpdate,
  onBack,
}: SegmentEditorScreenProps) {
  const [activeColorIndex, setActiveColorIndex] = useState<number | null>(null)

  const currentEffect = effects.find((e) => e.id === segment.fx)
  // WLED segments can store fewer than 3 slots; pad so every slot the effect uses has a color
  const colors: SegmentColor[] = [0, 1, 2].map((i) => segment.col?.[i] ?? [0, 0, 0])

  const handleColorChange = (index: number, color: SegmentColor) => {
    const newColors = [...colors]
    newColors[index] = color
    onUpdate({ col: newColors })
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <PageHeader
        title={title}
        subtitle={`LEDs ${segment.start}–${segment.stop - 1}`}
        onBack={onBack}
      />

      <ScreenContainer className="p-4 space-y-6">
        <div className="space-y-3">
          <Label
            htmlFor="segment-name"
            className="text-xs font-medium text-muted-foreground uppercase tracking-wide"
          >
            Name
          </Label>
          <Input
            id="segment-name"
            value={segment.n ?? ''}
            // WLED clears the name when it's sent empty
            onChange={(e) => onUpdate({ n: e.target.value })}
            placeholder={namePlaceholder}
            maxLength={SEGMENT_NAME_MAX_LENGTH}
          />
        </div>

        {/* Effect Selection */}
        <div className="space-y-3">
          <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
            Effect
          </Label>
          <Select
            value={segment.fx.toString()}
            onValueChange={(value) => {
              // The new effect may not use the open color slot
              setActiveColorIndex(null)
              onUpdate({ fx: parseInt(value, 10) })
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue>
                {currentEffect && (
                  <span className="flex items-center gap-2">
                    <span>{currentEffect.name}</span>
                    <EffectFlagBadges flags={currentEffect.flags} />
                  </span>
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              position="popper"
              className="max-w-none w-[var(--radix-select-trigger-width)]"
            >
              {effects.map((effect) => (
                <SelectItem
                  key={effect.id}
                  value={effect.id.toString()}
                  className="w-full [&>span:last-child]:w-full [&>span:last-child]:flex [&>span:last-child]:gap-2 [&>span:last-child]:items-center"
                >
                  <span className="flex-1 truncate">{effect.name}</span>
                  <EffectCapabilityIcons effect={effect} />
                  <EffectFlagBadges flags={effect.flags} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {currentEffect && currentEffect.parameters.length > 0 && (
            <div className="pt-3 space-y-3">
              <EffectParameterControls
                effect={currentEffect}
                values={{
                  sx: segment.sx,
                  ix: segment.ix,
                  c1: segment.c1,
                  c2: segment.c2,
                  c3: segment.c3,
                  o1: segment.o1 ?? false,
                  o2: segment.o2 ?? false,
                  o3: segment.o3 ?? false,
                }}
                onChange={(key, value) => {
                  onUpdate({ [key]: value } as Partial<Segment>)
                }}
              />
            </div>
          )}
        </div>

        {/* Colors & Palette */}
        {currentEffect && currentEffect.colors.length > 0 && (
          <div className="space-y-3">
            <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Colors
            </Label>

            <div className="flex gap-2">
              {currentEffect.colors.map((colorSlot) => {
                const i = colorSlot.index
                return (
                  <button
                    type="button"
                    key={i}
                    className={cn(
                      'flex-1 flex flex-col items-center gap-1 p-2 rounded-md transition-colors',
                      activeColorIndex === i
                        ? 'bg-[var(--color-list-item-bg-active)]'
                        : 'bg-muted/50 hover:bg-muted',
                    )}
                    onClick={() => setActiveColorIndex(activeColorIndex === i ? null : i)}
                  >
                    <ColorSwatch color={colors[i]} size="md" />
                    <span className="text-[10px] text-muted-foreground">{colorSlot.name}</span>
                  </button>
                )
              })}
            </div>

            {activeColorIndex !== null && (
              <div className="flex justify-center pt-2">
                <ColorPicker
                  color={colors[activeColorIndex]}
                  // Also when a color already has white, so it can be cleared even where the
                  // capabilities don't say (e.g. a preset segment the device isn't running)
                  showWhite={hasWhite || colors.some((c) => (c[3] ?? 0) > 0)}
                  onChange={(color) => handleColorChange(activeColorIndex, color)}
                />
              </div>
            )}
          </div>
        )}

        {/* Palette */}
        {currentEffect?.usesPalette && (
          <div className="space-y-3">
            <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Palette
            </Label>
            <Select
              value={segment.pal.toString()}
              onValueChange={(value) => onUpdate({ pal: parseInt(value, 10) })}
            >
              <SelectTrigger className="w-full h-auto data-[size=default]:h-auto py-3 [&_*[data-slot=select-value]]:!w-full [&_*[data-slot=select-value]]:!items-start">
                <SelectValue>
                  <div className="flex flex-col gap-1.5 w-full items-start">
                    <span className="text-left w-full">
                      {palettes.find((p) => p.id === segment.pal)?.name}
                    </span>
                    <PaletteColorStrip
                      colors={palettes.find((p) => p.id === segment.pal)?.colors || []}
                    />
                  </div>
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" className="w-[var(--radix-select-trigger-width)]">
                {palettes.map((palette) => (
                  <SelectItem
                    key={palette.id}
                    value={palette.id.toString()}
                    className="[&>span:last-child]:w-full"
                  >
                    <div className="flex flex-col gap-1.5 w-full min-w-0">
                      <span className="truncate">{palette.name}</span>
                      <PaletteColorStrip colors={palette.colors} />
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Brightness */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Brightness
            </Label>
            <span className="text-xs text-muted-foreground tabular-nums">
              {Math.round((segment.bri / 255) * 100)}%
            </span>
          </div>
          <Slider
            value={[segment.bri]}
            min={0}
            max={255}
            step={1}
            onValueChange={([value]) => onUpdate({ bri: value })}
          />
        </div>

        {/* LED Range */}
        <div className="space-y-2">
          <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
            LED Range
          </Label>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              value={segment.start}
              onChange={(e) => {
                const start = parseInt(e.target.value, 10)
                if (start >= 0) {
                  onUpdate({ start })
                }
              }}
              className="h-10 flex-1"
              placeholder="Start"
              aria-label="Start LED"
            />
            <span className="text-muted-foreground">–</span>
            <Input
              type="number"
              value={segment.stop - 1}
              onChange={(e) => {
                const inclusiveEnd = parseInt(e.target.value, 10)
                // A negative end would send stop <= 0, which WLED treats as "delete segment"
                if (inclusiveEnd >= 0) {
                  onUpdate({ stop: inclusiveEnd + 1 })
                }
              }}
              className="h-10 flex-1"
              placeholder="End"
              aria-label="End LED"
            />
            <span className="text-xs text-muted-foreground">
              {segment.stop - segment.start} LED{segment.stop - segment.start !== 1 ? 's' : ''}
            </span>
          </div>
        </div>

        {/* Advanced Segment Options */}
        <div className="space-y-4 pt-4 border-t border-border">
          <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
            Advanced Options
          </Label>

          {/* Grouping & Spacing */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-sm">Grouping</Label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {segment.grp ?? 1}
                </span>
              </div>
              <Slider
                value={[segment.grp ?? 1]}
                min={1}
                max={Math.min(255, segment.stop - segment.start)}
                step={1}
                onValueChange={([value]) => onUpdate({ grp: value })}
              />
              <p className="text-[10px] text-muted-foreground">LEDs that are treated as one</p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-sm">Spacing</Label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {segment.spc ?? 0}
                </span>
              </div>
              <Slider
                value={[segment.spc ?? 0]}
                min={0}
                max={255}
                step={1}
                onValueChange={([value]) => onUpdate({ spc: value })}
              />
              <p className="text-[10px] text-muted-foreground">LEDs to skip between groups</p>
            </div>
          </div>

          {/* Offset */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm">Offset</Label>
              <span className="text-xs text-muted-foreground tabular-nums">{segment.of ?? 0}</span>
            </div>
            <Slider
              value={[segment.of ?? 0]}
              min={-(segment.stop - segment.start)}
              max={segment.stop - segment.start}
              step={1}
              onValueChange={([value]) => onUpdate({ of: value })}
            />
            <p className="text-[10px] text-muted-foreground">Shift the effect start position</p>
          </div>

          {/* Toggle Options */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm">Reverse</Label>
                <p className="text-[10px] text-muted-foreground">
                  Play effect in reverse direction
                </p>
              </div>
              <Switch
                checked={segment.rev ?? false}
                onCheckedChange={(checked) => onUpdate({ rev: checked })}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm">Mirror</Label>
                <p className="text-[10px] text-muted-foreground">
                  Mirror effect from center outward
                </p>
              </div>
              <Switch
                checked={segment.mi ?? false}
                onCheckedChange={(checked) => onUpdate({ mi: checked })}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm">Freeze</Label>
                <p className="text-[10px] text-muted-foreground">Pause effect animation</p>
              </div>
              <Switch
                checked={segment.frz ?? false}
                onCheckedChange={(checked) => onUpdate({ frz: checked })}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm">Segment On</Label>
                <p className="text-[10px] text-muted-foreground">
                  Turn segment on/off independently
                </p>
              </div>
              <Switch
                checked={segment.on ?? true}
                onCheckedChange={(checked) => onUpdate({ on: checked })}
              />
            </div>
          </div>
        </div>
      </ScreenContainer>
    </div>
  )
}

interface EffectCapabilityIconsProps {
  effect: Effect
}

function EffectCapabilityIcons({ effect }: EffectCapabilityIconsProps) {
  return (
    <div className="flex items-center gap-1.5 text-muted-foreground">
      {/* Color count */}
      {effect.colors.length > 0 && (
        <div className="flex items-center gap-0.5">
          {Array.from({ length: effect.colors.length }).map((_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical icons, one per color slot
            <Circle key={i} className="h-2.5 w-2.5 fill-current" />
          ))}
        </div>
      )}

      {/* Palette support */}
      {effect.usesPalette && <Palette className="h-3.5 w-3.5" />}
    </div>
  )
}
