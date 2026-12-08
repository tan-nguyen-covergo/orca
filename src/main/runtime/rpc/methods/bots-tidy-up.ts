// Tidy-up over RPC: its state and last summary for Settings and the phone, Tidy now, Undo of the
// last one, which reverts that run's one History row, and `orca bot tidy-up show|set`.
import {
  botTidyUp,
  TIDY_UP_EVERY_LABELS,
  type BotTidyUp,
  type BotTidyUpView
} from '../../../../shared/bots/bot-tidy-up'
import {
  BotTidyUpAct,
  BotTidyUpSet,
  BotTidyUpShow,
  BotTidyUpUndo,
  type BotTidyUpSetParams
} from '../../../../shared/rpc-contract/bots-look-around-params'
import { noteInChat } from '../../../bots/bot-chat-status-line'
import { botHomeFolder } from '../../../bots/bot-home'
import { tidyUpState } from '../../../bots/bot-memory-tidy-up'
import { tidyUpTurnedOff } from '../../../bots/bot-memory-tidy-up-failures'
import { runtimeTidyUpRunner } from '../../../bots/bot-memory-tidy-up-runtime'
import { botRunFailure } from '../../../bots/bot-run-failure-code'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'
import { botNamedOrCalling, botToChange } from './bots-look-around'

function botById(context: RpcContext, botId: string) {
  context.runtime.bots.assertEnabled()
  const bot = context.runtime.bots.list().find((entry) => entry.id === botId)
  if (!bot) {
    throw new InvalidArgumentError('bot_not_found')
  }
  return bot
}

export function botTidyUpView(context: RpcContext, botId: string): BotTidyUpView {
  const bot = botById(context, botId)
  const { runtime } = context
  const setting = botTidyUp(bot)
  const state = tidyUpState(runtime.lookAround.get(bot.id))
  const lastRun = state.runs.at(-1)
  const rowId = state.last?.rowId
  // From what history holds in memory, never waiting on the disk: before the bot's history was read,
  // say not undone, read it once, and have the view read again then.
  let undone = false
  if (rowId != null) {
    const known = runtime.bots.memory.undoneKnown(bot.id, rowId)
    if (known === undefined) {
      runtime.bots.memory.whenUndoneKnown(bot.id, () =>
        runtime.notifyBotsChanged({ botIds: [bot.id], kinds: ['lookAround'] })
      )
    }
    undone = known === true
  }
  const error = lastRun?.endedAt !== undefined ? (lastRun.error ?? null) : null
  const turnedOff = tidyUpTurnedOff(state, bot)
  return {
    setting,
    last: state.last ? { ...state.last, undone } : null,
    ...(lastRun
      ? {
          lastRun: {
            startedAt: lastRun.startedAt,
            ...(lastRun.endedAt !== undefined ? { endedAt: lastRun.endedAt } : {})
          }
        }
      : {}),
    running: lastRun !== undefined && lastRun.endedAt === undefined,
    turnedOff,
    ...(turnedOff ? { turnedOffFailure: botRunFailure(turnedOff) } : {}),
    error,
    ...(error ? { failure: botRunFailure(error) } : {})
  }
}

/** What changed, in the words the chat line shows. */
export function tidyUpChangeText(before: BotTidyUp, after: BotTidyUp): string {
  if (before.on !== after.on) {
    return after.on ? 'Tidy memory turned on' : 'Tidy memory turned off'
  }
  return before.every !== after.every
    ? `Tidy memory updated: ${TIDY_UP_EVERY_LABELS[after.every]}`
    : 'Tidy memory unchanged'
}

// The same bot and the same rule as `orca bot look-around set`, saved the way Settings saves it.
async function setTidyUp(params: BotTidyUpSetParams, context: RpcContext) {
  const { bot, caller } = botToChange(params, context)
  const { on, every } = params
  // Read as saved, inside the update queue, so an owner's edit in Settings is not undone.
  let before = botTidyUp(bot)
  const saved = await context.runtime.bots.update(bot.id, (current) => {
    before = botTidyUp(current)
    return { tidyUp: { on, every } }
  })
  const change = tidyUpChangeText(before, botTidyUp(saved))
  noteInChat(caller, change)
  return {
    bot: { id: saved.id, name: saved.name },
    change,
    tidyUp: botTidyUpView(context, saved.id)
  }
}

export const BOT_TIDY_UP_METHODS = [
  defineMethod({
    name: 'bots.tidyUp.show',
    permission: 'workspace',
    params: BotTidyUpShow,
    handler: (params, context) => {
      const { bot } = botNamedOrCalling(params, context)
      return { bot: { id: bot.id, name: bot.name }, tidyUp: botTidyUpView(context, bot.id) }
    }
  }),
  defineMethod({
    name: 'bots.tidyUp.set',
    permission: 'workspace',
    params: BotTidyUpSet,
    handler: setTidyUp
  }),
  defineMethod({
    name: 'bots.tidyUp.get',
    permission: 'workspace',
    params: BotTidyUpAct,
    handler: (params, context) => ({ tidyUp: botTidyUpView(context, params.botId) })
  }),
  defineMethod({
    name: 'bots.tidyUp.now',
    permission: 'workspace',
    params: BotTidyUpAct,
    handler: (params, context) => {
      botById(context, params.botId)
      const outcome = runtimeTidyUpRunner(context.runtime).tidyNow(params.botId)
      if ('refused' in outcome) {
        throw new InvalidArgumentError(`tidy_now_${outcome.refused}`)
      }
      return outcome
    }
  }),
  defineMethod({
    name: 'bots.tidyUp.undo',
    permission: 'workspace',
    params: BotTidyUpUndo,
    handler: async (params, context) => {
      const bot = botById(context, params.botId)
      // A summary the client shows that a newer run has since replaced: it reloads, undoes nothing.
      if (tidyUpState(context.runtime.lookAround.get(bot.id)).last?.rowId !== params.rowId) {
        throw new InvalidArgumentError('tidy_up_stale')
      }
      const undone = await context.runtime.bots.memory.undo(
        bot.id,
        botHomeFolder(bot),
        params.rowId
      )
      return { undone, tidyUp: botTidyUpView(context, bot.id) }
    }
  })
]
