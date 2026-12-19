import { ref } from 'vue'
import { updateMixes, type MixChange } from '@/requests/home'
import { useToast } from '@/stores/notification'
import useHome from '@/stores/home'

// See all can be opened directly, even with the Home row hidden.
export const mixRevision = ref(0)

export async function changeMix(change: MixChange) {
    const { data, error } = await updateMixes(change)
    if (error || !data?.settings) {
        useToast().showError(data?.msg || 'Could not update your mixes.')
        return null
    }
    mixRevision.value++
    await useHome().refreshIfLoaded()
    return data.settings
}
