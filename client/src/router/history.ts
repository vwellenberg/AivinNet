import { ref } from 'vue'
import { createWebHashHistory } from 'vue-router'

export const profileMenuOpen = ref(false)

export function createAppHistory(base?: string) {
    const navigation = createWebHashHistory(base)
    const listen = navigation.listen

    navigation.listen = listener =>
        listen((to, from, info) => {
            // Vue Router's history has already updated its position. Skip
            // route hooks only when traversing the profile entry at the same
            // URL, so App.vue cannot reset the scroll position. A later
            // window popstate listener fires too late in Chromium.
            if (to === from && (profileMenuOpen.value || history.state?.aivinnetProfileMenu === true)) return
            listener(to, from, info)
        })

    return navigation
}
