import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { applyBotUpdates, type BotHostUpdates } from '../../../../shared/rpc-contract/bots-params'
import type { RpcContext } from '../core'
import { BOT_TIDY_UP_METHODS } from './bots-tidy-up'

const notes = vi.hoisted(() => [] as { sessionId: string | undefined; text: string }[])
vi.mock('../../../bots/bot-chat-status-line', () => ({
  noteInChat: (sessionId: string | undefined, text: string) => notes.push({ sessionId, text })
}))

const set = BOT_TIDY_UP_METHODS.find((method) => method.name === 'bots.tidyUp.set')!
const show = BOT_TIDY_UP_METHODS.find((method) => method.name === 'bots.tidyUp.show')!

let bots: Bot[]
// The runtime the handlers read; `update` runs the same applyBotUpdates the Settings save does.
function context(lookOf: string | null = null): RpcContext {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handlers read only these runtime fields.
  const runtime = {
    bots: {
      assertEnabled: () => {},
      list: () => bots,
      update: async (id: string, edit: (bot: Bot) => BotHostUpdates) => {
        const bot = bots.find((entry) => entry.id === id)!
        const next = applyBotUpdates(bot, edit(bot))
        bots = bots.map((entry) => (entry.id === id ? next : entry))
        return next
      }
    },
    lookAround: {
      botOfLook: (sessionId: string) => (sessionId === lookOf ? 'b1' : null),
      get: () => ({})
    }
  } as unknown as RpcContext['runtime']
  return { caller: { kind: 'desktop' }, runtime }
}

describe('bots.tidyUp.set', () => {
  beforeEach(() => {
    notes.length = 0
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handlers read only these bot fields.
    bots = [
      { id: 'b1', name: 'Codi', agent: 'claude', members: [] },
      { id: 'b2', name: 'Nova', agent: 'codex', members: [], tidyUp: { on: false } }
    ] as unknown as Bot[]
  })

  it('turns it off', async () => {
    const result = await set.handler({ botId: 'b1', on: false }, context())
    expect(result.change).toBe('Tidy memory turned off')
    expect(bots[0].tidyUp).toEqual({ on: false, every: 'night' })
    expect(result.tidyUp.setting.on).toBe(false)
  })

  it('stamps since when it turns on', async () => {
    const before = Date.now()
    const result = await set.handler({ botId: 'b2', on: true }, context())
    expect(result.change).toBe('Tidy memory turned on')
    expect(bots[1].tidyUp?.on).toBe(true)
    expect(bots[1].tidyUp?.since).toBeGreaterThanOrEqual(before)
    expect(result.tidyUp.setting.since).toBe(bots[1].tidyUp?.since)
  })

  it('changes how often, keeping on/off', async () => {
    const result = await set.handler({ botId: 'b1', every: 'week' }, context())
    expect(result.change).toBe('Tidy memory updated: Once a week, after 3 AM')
    expect(bots[0].tidyUp).toEqual({ on: true, every: 'week' })
  })

  it('refuses an unknown bot', async () => {
    await expect(set.handler({ botId: 'nope', on: false }, context())).rejects.toThrow(
      'bot_not_found'
    )
  })

  it('needs --bot outside a bot chat', async () => {
    await expect(set.handler({ on: false }, context())).rejects.toThrow('Name the bot with --bot')
  })

  it('refuses a look-around run, as look-around set does', async () => {
    await expect(
      set.handler({ callerSessionId: 'look-1', botId: 'b1', on: false }, context('look-1'))
    ).rejects.toThrow('Looking around can only read.')
    expect(bots[0].tidyUp).toBeUndefined()
  })

  it('notes the change in the calling chat', async () => {
    await set.handler({ callerSessionId: 'chat-9', botId: 'b1', on: false }, context())
    expect(notes).toEqual([{ sessionId: 'chat-9', text: 'Tidy memory turned off' }])
  })
})

describe('bots.tidyUp.show', () => {
  it('reads the setting of the named bot', async () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler reads only these bot fields.
    bots = [{ id: 'b1', name: 'Codi', agent: 'claude', members: [] }] as unknown as Bot[]
    const result = await show.handler({ botId: 'b1' }, context())
    expect(result.bot).toEqual({ id: 'b1', name: 'Codi' })
    expect(result.tidyUp.setting).toEqual({ on: true, every: 'night' })
    expect(result.tidyUp.lastRun).toBeUndefined()
  })
})
