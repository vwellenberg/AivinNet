import { compileString, type StringOptions } from 'sass-embedded'
import { resolveConfig } from 'vite'
import { expect, it } from 'vitest'

// The header from vite.config.ts goes in front of every component's styles, so one
// warning in it is printed hundreds of times. At 32,000 lines per build the server's
// journal dropped messages, and a real error could have been among them.
it('the shared Sass header compiles without a warning', async () => {
    const config = await resolveConfig({ configFile: 'vite.config.ts', logLevel: 'silent' }, 'build')
    const scss: { additionalData: string } & Pick<StringOptions<'sync'>, 'silenceDeprecations'> =
        config.css.preprocessorOptions!.scss as never
    const warnings: string[] = []

    compileString(scss.additionalData.replaceAll('@/', ''), {
        loadPaths: ['src'],
        silenceDeprecations: scss.silenceDeprecations,
        logger: { warn: message => warnings.push(message) },
    })

    expect(warnings).toEqual([])
})
