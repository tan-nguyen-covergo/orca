import type { CommandHandler } from '../dispatch/dispatch'
import { getOptionalStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { callerChat } from '../automations/automation-caller-chat'
import {
  TIDY_UP_EVERY_CHOICES,
  TIDY_UP_EVERY_LABELS,
  tidyUpChangeCount,
  type BotTidyUpView,
  type TidyUpEvery
} from '../../shared/bots/bot-tidy-up'
import { callBots, findBot } from './bot'
import { choice } from './bot-look-around'

type TidyUpResult = { bot: { id: string; name: string }; tidyUp: BotTidyUpView }

/** What `bot tidy-up set` asks to change: --on/--off and --every, each only when given. */
export function tidyUpChange(flags: Map<string, string | boolean>): {
  on?: boolean
  every?: TidyUpEvery
} {
  const on = choice(flags, 'on', 'off')
  const every = getOptionalStringFlag(flags, 'every')
  const known = TIDY_UP_EVERY_CHOICES.find((entry) => entry === every)
  if (every !== undefined && !known) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--every must be ${TIDY_UP_EVERY_CHOICES.join(' or ')}`
    )
  }
  return { ...(on !== undefined ? { on } : {}), ...(known ? { every: known } : {}) }
}

const when = (at: number) => new Date(at).toLocaleString()

export function tidyUpText({ bot, tidyUp }: TidyUpResult): string {
  const { setting, lastRun, last, running, error, turnedOff } = tidyUp
  const since =
    setting.on && setting.since !== undefined ? ` (on since ${when(setting.since)})` : ''
  const lines = [
    `${bot.name}: Tidy memory ${setting.on ? 'on' : 'off'} · ${TIDY_UP_EVERY_LABELS[setting.every]}${since}`
  ]
  if (turnedOff) {
    lines.push(`Turned itself off: ${turnedOff}`)
  }
  lines.push(
    lastRun
      ? `Last run: ${when(lastRun.startedAt)}${running ? ', still running' : error ? `, failed: ${error}` : ''}`
      : // An older host sends no lastRun.
        'Last run: none known'
  )
  if (last) {
    const count = tidyUpChangeCount(last)
    lines.push(`Last change: ${when(last.at)}, ${count} changes${last.undone ? ' (undone)' : ''}`)
  }
  return lines.join('\n')
}

export const BOT_TIDY_UP_HANDLERS: Record<string, CommandHandler> = {
  'bot tidy-up show': async ({ flags, client, json }) => {
    const selector = getOptionalStringFlag(flags, 'bot')
    const botId = selector ? (await findBot(client, selector)).id : undefined
    const result = await callBots<TidyUpResult>(client, 'bots.tidyUp.show', {
      ...callerChat(),
      ...(botId ? { botId } : {})
    })
    printResult(result, json, tidyUpText)
  },
  'bot tidy-up set': async ({ flags, client, json }) => {
    const change = tidyUpChange(flags)
    const selector = getOptionalStringFlag(flags, 'bot')
    const botId = selector ? (await findBot(client, selector)).id : undefined
    const result = await callBots<TidyUpResult & { change: string }>(client, 'bots.tidyUp.set', {
      ...callerChat(),
      ...(botId ? { botId } : {}),
      ...change
    })
    printResult(result, json, (value) => value.change)
  }
}
