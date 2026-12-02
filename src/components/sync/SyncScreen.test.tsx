import { QueryClient } from '@tanstack/react-query'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { useFakeWled } from '@/test/fake-wled/adapters/vitest'
import { renderWithController } from '@/test/renderWithController'
import { configPosts, rowControl } from '@/test/settingsHelpers'
import type { WledFullConfig } from '@/types/wled'
import { SyncScreen } from './SyncScreen'

describe('SyncScreen', () => {
  const device = useFakeWled()
  const cfg = () => device.sim.cfg as unknown as WledFullConfig

  const renderSync = async () => {
    await renderWithController(device, <SyncScreen onBack={() => {}} />)
    await screen.findByText('Receive Colors')
  }

  it('saves one nested sync option and keeps its siblings', async () => {
    await renderSync()
    await userEvent.click(rowControl('Receive Colors'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(cfg().if.sync.recv.col).toBe(false))
    expect(cfg().if.sync.recv).toMatchObject({ bri: true, fx: true, grp: 1 })
    expect(cfg().if.sync.send).toMatchObject({ hue: true, grp: 1 })
    // Only the edited field is sent, so a stale cached sibling can't undo a change made elsewhere
    expect(configPosts(device)).toEqual([{ if: { sync: { recv: { col: false } } } }])
  })

  it("doesn't save a sibling changed elsewhere after the screen loaded", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await renderWithController(device, <SyncScreen onBack={() => {}} />, queryClient)
    await screen.findByText('Receive Colors')
    await userEvent.click(rowControl('Receive Colors'))
    // WLED's own UI turns off Receive Brightness, and the config is read again
    cfg().if.sync.recv.bri = false
    await act(() => queryClient.refetchQueries())
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(configPosts(device)).toHaveLength(1))
    expect(configPosts(device)[0]).toEqual({ if: { sync: { recv: { col: false } } } })
  })

  it("doesn't POST when every edit was changed back", async () => {
    await renderSync()
    await userEvent.click(rowControl('Receive Colors'))
    await userEvent.click(rowControl('Receive Colors'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    // The edits are cleared (Save goes away) without a request
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument(),
    )
    expect(configPosts(device)).toEqual([])
  })

  it('enables MQTT with a broker and password', async () => {
    await renderSync()
    await userEvent.click(rowControl('Enable MQTT'))
    await userEvent.type(await screen.findByLabelText('Broker Address'), '10.0.0.5')
    await userEvent.type(screen.getByLabelText('Password'), 'pw')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(cfg().if.mqtt.en).toBe(true))
    expect(cfg().if.mqtt).toMatchObject({
      broker: '10.0.0.5',
      pskl: 2,
      port: 1883,
      topics: { device: 'wled/000000', group: 'wled/all' },
    })
    expect(cfg().if.sync.recv.col).toBe(true)
  })

  it('saves several edited sections together', async () => {
    await renderSync()
    await userEvent.click(rowControl('Receive Effects'))
    await userEvent.click(rowControl('Enable MQTT'))
    await userEvent.click(rowControl('Alexa Emulation'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(cfg().if.va.alexa).toBe(true))
    expect(cfg().if.mqtt.en).toBe(true)
    expect(cfg().if.sync.recv.fx).toBe(false)
    // In one request, so a failure can't leave some sections saved and others not (B3)
    expect(configPosts(device)).toHaveLength(1)
  })

  it('saves nothing when a multi-section save fails, and a retry sends it all', async () => {
    device.sim.fail((r) => r.method === 'POST' && r.path === '/json/cfg', { status: 500, times: 1 })
    await renderSync()
    await userEvent.click(rowControl('Receive Effects'))
    await userEvent.click(rowControl('Alexa Emulation'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(device.sim.requests.some((r) => r.failed)).toBe(true))
    expect(cfg().if.sync.recv.fx).toBe(true)
    expect(cfg().if.va.alexa).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(cfg().if.va.alexa).toBe(true))
    expect(cfg().if.sync.recv.fx).toBe(false)
  })
})
