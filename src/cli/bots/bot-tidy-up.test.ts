import { describe, expect, it } from 'vitest'
import { parseArgs, validateCommandAndFlags } from '../arguments/args'
import { COMMAND_SPECS } from '../specs'
import { tidyUpChange, tidyUpText } from './bot-tidy-up'

const paths = COMMAND_SPECS.map((spec) => spec.path)
const parse = (args: string[]) => {
  const parsed = parseArgs(args, paths, COMMAND_SPECS)
  validateCommandAndFlags(COMMAND_SPECS, parsed)
  return parsed
}

describe('bot tidy-up set', () => {
  it.each([
    [['--off'], { on: false }],
    [['--on', '--every', 'week'], { on: true, every: 'week' }],
    [['--every=night', '--bot', 'Codi', '--json'], { every: 'night' }],
    [[], {}]
  ])('reads %j', (args, change) => {
    const parsed = parse(['bot', 'tidy-up', 'set', ...args])
    expect(parsed.commandPath).toEqual(['bot', 'tidy-up', 'set'])
    expect(tidyUpChange(parsed.flags)).toEqual(change)
  })

  it('reads --bot', () => {
    expect(
      parse(['bot', 'tidy-up', 'set', '--bot', 'HawkEye - Admin', '--off']).flags.get('bot')
    ).toBe('HawkEye - Admin')
  })

  it('refuses --on with --off, and an unknown --every', () => {
    expect(() => tidyUpChange(parse(['bot', 'tidy-up', 'set', '--on', '--off']).flags)).toThrow(
      'not both'
    )
    expect(() => tidyUpChange(parse(['bot', 'tidy-up', 'set', '--every', 'hourly']).flags)).toThrow(
      '--every must be night or week'
    )
  })

  it('refuses a flag it does not take', () => {
    expect(() => parse(['bot', 'tidy-up', 'set', '--focus', 'x'])).toThrow()
  })
})

describe('bot tidy-up show', () => {
  it('takes --bot and --json', () => {
    expect(parse(['bot', 'tidy-up', 'show', '--bot', 'Codi', '--json']).commandPath).toEqual([
      'bot',
      'tidy-up',
      'show'
    ])
  })

  it('prints the setting and the last run', () => {
    const text = tidyUpText({
      bot: { id: 'b1', name: 'Codi' },
      tidyUp: {
        setting: { on: true, every: 'week', since: 0 },
        lastRun: { startedAt: 0 },
        last: null,
        running: true,
        turnedOff: null,
        error: null
      }
    })
    expect(text).toContain('Codi: Tidy memory on · Once a week, after 3 AM (on since')
    expect(text).toContain(', still running')
  })
})
