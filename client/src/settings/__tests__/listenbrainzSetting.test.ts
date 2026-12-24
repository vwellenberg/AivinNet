import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { useAxios, showError } = vi.hoisted(() => ({ useAxios: vi.fn(), showError: vi.fn() }))

vi.mock('@/requests/useAxios', () => ({ default: useAxios }))
vi.mock('@/stores/notification', () => ({
    NotifType: { Success: 'success', Error: 'error' },
    useToast: () => ({ showNotification: vi.fn(), showError, showGenericError: vi.fn() }),
}))

import TextInput from '@/components/SettingsView/Components/TextInput.vue'
import Group from '@/components/SettingsView/Group.vue'
import audio from '@/settings/audio'
import { SettingType } from '@/settings/enums'
import useAuth from '@/stores/auth'
import useListenBrainz from '@/stores/listenbrainz'
import { searchSettings } from '@/utils/settingsSearch'

// Settings → Audio: ListenBrainz scrobbling (#1134).
const TOKEN = '0f8fad5b-d9cb-469f-a165-70867728950e'

const answer = (enabled: boolean, has_token: boolean, rejected = false) => ({
    status: 200,
    data: { enabled, has_token, rejected },
})

describe('ListenBrainz settings', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useAuth().user.roles = ['user']
        useAxios.mockReset()
        showError.mockReset()
    })

    const pane = () => audio.groups[0]
    const row = (title: string) => pane().settings.find(s => s.title === title)!
    const send = () => row('Send listens to ListenBrainz')
    const token = () => row('ListenBrainz user token')
    const remove = () => row('Remove ListenBrainz token')

    /** The pane opened and the server has answered. */
    async function opened(enabled = false, hasToken = false) {
        useAxios.mockResolvedValueOnce(answer(enabled, hasToken))
        pane().onShow!()
        await flushPromises()
        useAxios.mockClear()
    }

    it('is in the Audio pane: a switch and a masked token field', async () => {
        await opened()
        expect(send().type).toBe(SettingType.binary)
        expect(token().type).toBe(SettingType.textinput)
        expect(token().secret).toBe(true)
        expect(send().state!()).toBe(false)
        expect(token().state!()).toBe('')
    })

    it('is not offered to the guest account, and asks nothing for it', () => {
        useAuth().user.roles = ['guest']
        expect([send(), token(), remove()].map(s => s.show_if!())).toEqual([false, false, false])
        pane().onShow!()
        expect(useAxios).not.toHaveBeenCalled()
    })

    it('reads the state from the server when the pane opens', async () => {
        useAxios.mockResolvedValue(answer(true, true))
        pane().onShow!()
        await flushPromises()

        expect(useAxios).toHaveBeenCalledWith({ url: '/plugins/listenbrainz', method: 'GET', silent: true })
        expect(send().state!()).toBe(true)
        expect(token().desc).toContain('A token is saved')
        expect(remove().show_if!()).toBe(true)
    })

    it('a search result loads the state too', async () => {
        const [hit] = searchSettings([audio], 'listenbrainz token')
        expect(hit.matches!.onShow).toBe(pane().onShow)
    })

    it('shows no switch and claims nothing until the server has answered', () => {
        expect(send().type).not.toBe(SettingType.binary)
        expect(send().button_text!()).toBe('Loading…')
        expect(token().desc).not.toContain('No token saved')
    })

    it('says that loading failed; a tap asks again instead of guessing a value to save', async () => {
        useAxios.mockResolvedValue({ status: 500, error: 'boom' })
        pane().onShow!()
        await flushPromises()

        expect(send().type).not.toBe(SettingType.binary)
        expect(send().desc).toContain('Could not load')
        expect(send().button_text!()).toBe('Retry')
        expect(token().desc).not.toContain('No token saved')

        useAxios.mockClear()
        useAxios.mockResolvedValue(answer(true, true))
        await send().action()

        expect(useAxios).toHaveBeenCalledOnce()
        expect(useAxios).toHaveBeenCalledWith({ url: '/plugins/listenbrainz', method: 'GET', silent: true })
        expect(send().type).toBe(SettingType.binary)
        expect(send().state!()).toBe(true)
        expect(send().desc).not.toContain('Could not load')
    })

    it.each([true, false])('the switch that shows %j sends the opposite value', async enabled => {
        await opened(enabled, true)
        useAxios.mockResolvedValue(answer(!enabled, true))
        await send().action()

        expect(useAxios).toHaveBeenCalledWith({
            url: '/plugins/listenbrainz',
            props: { enabled: !enabled },
            method: 'PUT',
        })
        expect(send().state!()).toBe(!enabled)
    })

    it('keeps the switch where it was and says so when the server refuses', async () => {
        await opened()
        useAxios.mockResolvedValue({ status: 500, error: 'boom' })
        await send().action()

        expect(send().state!()).toBe(false)
        expect(showError).toHaveBeenCalledOnce()
    })

    it('passes the token on and keeps no copy of it', async () => {
        useAxios.mockResolvedValue(answer(false, true))
        expect(await token().action(`  ${TOKEN} `)).toBe(true)

        expect(useAxios).toHaveBeenCalledWith({
            url: '/plugins/listenbrainz',
            props: { token: TOKEN },
            method: 'PUT',
        })
        expect(JSON.stringify(useListenBrainz().$state)).not.toContain(TOKEN)
        expect(token().state!()).toBe('')
        expect(token().desc).not.toContain(TOKEN)
    })

    it.each([undefined, '', '   '])('saving %j does nothing: removing has its own button', async value => {
        expect(await token().action(value)).toBe(false)
        expect(useAxios).not.toHaveBeenCalled()
    })

    it('a click on the text of the token or remove row changes nothing', () => {
        token().defaultAction!()
        remove().defaultAction!()
        expect(useAxios).not.toHaveBeenCalled()
    })

    it('removes the token', async () => {
        useListenBrainz().hasToken = true
        useAxios.mockResolvedValue(answer(true, false))
        await remove().action()

        expect(useAxios).toHaveBeenCalledWith({ url: '/plugins/listenbrainz', props: { token: '' }, method: 'PUT' })
        expect(remove().show_if!()).toBe(false)
    })

    it('says when ListenBrainz refused the token, and still offers to drop what waits', async () => {
        useAxios.mockResolvedValue(answer(true, false, true))
        pane().onShow!()
        await flushPromises()
        expect(token().desc).toContain('refused the token')
        expect(remove().show_if!()).toBe(true)
    })

    it('loads once per pane, not for every new copy of it the search builds', async () => {
        const onShow = vi.fn()
        const group = () => ({ title: 'Playback', settings: [], onShow })
        const shown = mount(Group, { props: { group: group() } })

        await shown.setProps({ group: group() })
        expect(onShow).toHaveBeenCalledTimes(1)

        // Another pane, and back.
        await shown.setProps({ group: { title: 'Other', settings: [] } })
        await shown.setProps({ group: group() })
        expect(onShow).toHaveBeenCalledTimes(2)
    })

    it('masks the field and empties it once saved', async () => {
        const field = mount(TextInput, { props: { text: '', secret: true } })
        const input = field.get('input')
        expect(input.attributes('type')).toBe('password')

        await input.setValue(TOKEN)
        await field.get('form').trigger('submit')

        expect(field.emitted('submit')).toEqual([[TOKEN]])
        expect((input.element as HTMLInputElement).value).toBe('')
    })

    it('leaves a plain field as it was', async () => {
        const field = mount(TextInput, { props: { text: 'https://a.example' } })
        const input = field.get('input')
        expect(input.attributes('type')).toBe('text')
        expect(input.attributes('inputmode')).toBe('url')

        await field.get('form').trigger('submit')

        expect((input.element as HTMLInputElement).value).toBe('https://a.example')
    })
})
