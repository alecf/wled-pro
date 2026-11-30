import { Pencil, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmationDialog } from '@/components/common/ConfirmationDialog'
import { EmptyState } from '@/components/common/EmptyState'
import { ErrorState } from '@/components/common/ErrorState'
import { List, ListItem, ListSection } from '@/components/common/List'
import { LoadingScreen } from '@/components/common/LoadingScreen'
import { ScreenContainer } from '@/components/layout/ScreenContainer'
import { Button } from '@/components/ui/button'
import { useControllerContext } from '@/contexts/ControllerContext'
import { useDeletePreset, usePresets, useResetPresets } from '@/hooks/usePresets'
import { useSleepTimer } from '@/hooks/useSleepTimer'
import { createDefaultSegment } from '@/lib/lightshow'
import { showSwatchColors } from '@/lib/segmentPreview'
import { segmentsToDeviceUpdate } from '@/lib/wled-state'
import { MasterControls } from './MasterControls'
import { PresetCard } from './PresetCard'

interface PresetsScreenProps {
  onEditCurrentState?: () => void
  onEditPreset?: (presetId: number) => void
}

export function PresetsScreen({ onEditCurrentState, onEditPreset }: PresetsScreenProps) {
  const baseUrl = useControllerContext().controller.url
  const { presets, isLoading: presetsLoading, error, refetch } = usePresets(baseUrl)
  const { state, info, toggle, setBrightness, queueUpdate, send } = useControllerContext()
  const deletePreset = useDeletePreset(baseUrl)
  const sleepTimer = useSleepTimer()
  const resetPresets = useResetPresets(baseUrl)

  const [loadingPresetId, setLoadingPresetId] = useState<number | null>(null)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [presetToDelete, setPresetToDelete] = useState<number | null>(null)
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)

  const handleActivatePreset = async (presetId: number) => {
    setLoadingPresetId(presetId)
    try {
      await send({ ps: presetId })
    } catch (error) {
      toast.error('Failed to load light show')
      console.error(error)
    } finally {
      setLoadingPresetId(null)
    }
  }

  const handleDeletePreset = (presetId: number) => {
    setPresetToDelete(presetId)
    setDeleteConfirmOpen(true)
  }

  const confirmDeletePreset = async () => {
    if (presetToDelete === null) return
    try {
      await deletePreset.mutateAsync(presetToDelete)
    } catch (error) {
      toast.error('Failed to delete light show')
      console.error(error)
    }
    setPresetToDelete(null)
  }

  const confirmResetAllPresets = async () => {
    try {
      await resetPresets.mutateAsync()
    } catch (error) {
      toast.error('Failed to reset presets')
      console.error(error)
    }
  }

  const handleCreateNewLightShow = () => {
    if (!info || !state) return

    // Replace all segments with a single one covering the entire LED strip
    queueUpdate({
      seg: segmentsToDeviceUpdate(
        [createDefaultSegment(info.leds.count)],
        state.seg.map((s) => s.id),
      ),
    })

    // Open the current state editor
    onEditCurrentState?.()
  }

  // Only reachable from the error state below (a corrupted presets file)
  const resetConfirmDialog = (
    <ConfirmationDialog
      open={resetConfirmOpen}
      onOpenChange={setResetConfirmOpen}
      title="Reset All Presets?"
      description="This will delete ALL presets on the device. This cannot be undone. Continue?"
      confirmLabel="Reset All"
      confirmVariant="destructive"
      onConfirm={confirmResetAllPresets}
    />
  )

  // Loading state
  if (presetsLoading && presets.length === 0) {
    return <LoadingScreen />
  }

  // Error state
  if (error) {
    const isCorrupted = error.message.includes('Invalid JSON')
    return (
      <ScreenContainer className="p-4">
        <ErrorState
          title="Failed to load presets"
          message={error.message}
          onRetry={() => refetch()}
        />
        {isCorrupted && (
          <div className="flex flex-col items-center gap-4 mt-4">
            <Button
              variant="destructive"
              onClick={() => setResetConfirmOpen(true)}
              disabled={resetPresets.isPending}
            >
              {resetPresets.isPending ? 'Resetting...' : 'Reset All Presets'}
            </Button>
            <p className="text-xs text-muted-foreground max-w-xs text-center">
              The presets file appears to be corrupted. Resetting will delete all presets on the
              device.
            </p>
          </div>
        )}
        {resetConfirmDialog}
      </ScreenContainer>
    )
  }

  // Playlists are presets too; they're managed on the playlist screen
  const lightShows = presets.filter((p) => !p.playlist)

  const currentColors = showSwatchColors(state?.seg ?? [])

  return (
    <ScreenContainer className="p-4 space-y-4">
      {/* Master controls */}
      {state && (
        <MasterControls
          isOn={state.on}
          brightness={state.bri}
          onToggle={toggle}
          onBrightnessChange={setBrightness}
          onActivateSleepTimer={() => sleepTimer.start(state.nl)}
          sleepTimerActive={state.nl.on}
          sleepTimerPending={sleepTimer.pending !== null}
        />
      )}

      {/* Current State */}
      {state && (
        <List>
          <ListItem onClick={onEditCurrentState}>
            <div className="flex items-center gap-3 min-h-[52px]">
              {/* Color swatches */}
              <div className="flex -space-x-1">
                {currentColors.length > 0 ? (
                  currentColors.map((color, i) => (
                    <div
                      // biome-ignore lint/suspicious/noArrayIndexKey: fixed-position swatches; the same color can repeat
                      key={i}
                      className="w-7 h-7 rounded-full border-2 border-background shadow-sm"
                      style={{ backgroundColor: color }}
                    />
                  ))
                ) : (
                  <div className="w-7 h-7 rounded-full border-2 border-background bg-muted" />
                )}
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <h3 className="font-medium">Current State</h3>
                <p className="text-xs text-muted-foreground">
                  {state.seg.length} segment{state.seg.length !== 1 ? 's' : ''} • Tap to edit & save
                </p>
              </div>

              {/* Edit icon */}
              <div className="text-muted-foreground">
                <Pencil className="h-5 w-5" />
              </div>
            </div>
          </ListItem>
        </List>
      )}

      {/* Preset list */}
      {lightShows.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No Saved Light Shows"
          description="Edit the current state above and save it as a light show"
        />
      ) : (
        <ListSection title="Saved Light Shows">
          {lightShows.map((preset) => (
            <PresetCard
              key={preset.id}
              preset={preset}
              isActive={state?.ps === preset.id}
              isLoading={loadingPresetId === preset.id}
              onActivate={() => handleActivatePreset(preset.id)}
              onEdit={() => onEditPreset?.(preset.id)}
              onDelete={() => handleDeletePreset(preset.id)}
            />
          ))}
        </ListSection>
      )}

      {/* Create New Light Show button */}
      <Button
        variant="outline"
        className="w-full"
        onClick={handleCreateNewLightShow}
        disabled={!info}
      >
        <Sparkles className="mr-2 h-4 w-4" />
        Create New Light Show
      </Button>

      {/* Confirmation Dialogs */}
      <ConfirmationDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Delete Preset?"
        description="This action cannot be undone."
        confirmLabel="Delete"
        confirmVariant="destructive"
        onConfirm={confirmDeletePreset}
      />
    </ScreenContainer>
  )
}
