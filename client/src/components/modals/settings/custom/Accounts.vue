<template>
    <Profile :adding_user="true" v-if="showAddUser" @user-added="userAdded" />
    <div class="accountsettings" v-else>
        <div class="asettings">
            <ToggleSetting
                v-for="s in account_settings"
                :key="s.title"
                :title="s.title"
                :value="s.value.value"
                :desc="s.desc"
                @click="s.action"
            />
        </div>
        <div class="ahead">
            <div class="h2">All users</div>
            <button class="adduser btn-pill btn-glyph-label" @click="showAddUser = true">
                <PlusSvg aria-hidden="true" />
                <span class="text">New user</span>
            </button>
        </div>
        <TransitionGroup name="list">
            <div
                class="usercard rounded"
                v-auto-animate
                v-for="(user, index) in users"
                :key="user.id"
                :class="{
                    selected: user.id === selectedUser,
                    secondchild: index == 1,
                }"
            >
                <!-- Two controls side by side, not one row that swallows a
                     second: the row used to be a clickable <div> with the delete
                     glyph inside it, held apart only by `@click.stop` — neither
                     reachable by keyboard (#137). -->
                <div class="userinfo">
                    <button
                        type="button"
                        class="user-toggle"
                        :aria-expanded="user.id === selectedUser"
                        @click="selectUser(user.id)"
                    >
                        <Avatar :name="user.username" :size="47" />
                        <div class="details">
                            <div class="name">
                                {{ user.firstname || user.username }}
                            </div>
                            <div class="roles">
                                <span class="role" v-for="role in user.roles" :key="role">{{ role }}</span>
                            </div>
                        </div>
                    </button>
                    <button
                        v-if="auth.user.username !== user.username"
                        type="button"
                        class="delete"
                        :aria-label="`Delete ${user.username}`"
                        @click="deleteUser(user)"
                    >
                        <DeleteSvg />
                    </button>
                </div>
                <div class="usettins" v-if="user.id === selectedUser">
                    <ToggleSetting
                        v-for="setting in usettings"
                        :key="setting.title"
                        :title="setting.title"
                        :desc="setting.desc"
                        :value="setting.value(user.roles)"
                        :class="{
                            disabled:
                                setting.title === 'Admin' &&
                                users.filter(u => u.roles.includes('admin')).length === 1 &&
                                user.roles.includes('admin') &&
                                user.username === auth.user.username,
                        }"
                        @click="() => setting.action(user)"
                    />
                </div>
            </div>
        </TransitionGroup>
    </div>
</template>

<script setup lang="ts">
import { User } from '@/interfaces'
import { getAllUsers } from '@/requests/auth'
import { updateConfig } from '@/requests/settings'
import { SettingType } from '@/settings/enums'
import { onMounted, ref } from 'vue'

import useAuth from '@/stores/auth'
import { useToast } from '@/stores/notification'

import DeleteSvg from '@/assets/icons/delete.svg'
import PlusSvg from '@/assets/icons/plus.svg'
import Avatar from '@/components/shared/Avatar.vue'
import Profile from '../Profile.vue'
import ToggleSetting from './ToggleSetting.vue'

const auth = useAuth()
const toast = useToast()

const selectedUser = ref(0)
const users = ref(<User[]>[])
const showAddUser = ref(false)

const settingsMap = {
    enableGuest: ref(false),
    usersOnLogin: ref(false),
} as { [key: string]: { value: boolean } }

const account_settings = [
    {
        title: 'Enable guest access',
        desc: 'Allow users to access the site without an account',
        type: SettingType.binary,
        value: settingsMap.enableGuest,
        action: async () => {
            if (settingsMap.enableGuest.value) {
                const success = await auth.deleteUser('guest')

                if (success) {
                    settingsMap.enableGuest.value = !settingsMap.enableGuest.value
                }
                return
            }

            settingsMap.enableGuest.value = await auth.addGuestUser()
        },
    },
    {
        title: 'Show users on login',
        desc: 'Show a list of users on your server when logging in',
        type: SettingType.binary,
        value: settingsMap.usersOnLogin,
        action: async () => {
            const res = await updateConfig('usersOnLogin', !settingsMap.usersOnLogin.value)

            if (res.status === 200) {
                settingsMap.usersOnLogin.value = !settingsMap.usersOnLogin.value
                return
            }

            if (res.data.msg) {
                return toast.showError(res.data.msg)
            }

            toast.showGenericError()
        },
    },
]

const usettings = [
    {
        title: 'Admin',
        desc: 'Can do anything',
        value: (roles: string[]) => {
            return roles.includes('admin')
        },
        action: async (user: User) => {
            let initialRoles = [...user.roles]
            let roles = [...user.roles]

            if (roles.includes('admin')) {
                roles = roles.filter(r => r !== 'admin')
            } else {
                roles.push('admin')
            }

            const success = await auth.updateProfile({
                id: user.id,
                roles: roles,
            })

            if (success) {
                user.roles = roles
            } else {
                user.roles = initialRoles
            }
        },
    },
]

async function deleteUser(user: User) {
    if (user.username === auth.user.username) {
        return toast.showError('Sorry! You cannot delete yourself')
    }

    const success = await auth.deleteUser(user.username)

    if (success) {
        setTimeout(() => {
            users.value = users.value.filter(u => u.id !== user.id)
        }, 500)
    }
}

function userAdded(user: User) {
    showAddUser.value = false

    setTimeout(() => {
        // insert user after last admin
        const lastAdmin = users.value.findIndex(u => u.roles.includes('admin'))
        users.value.splice(lastAdmin + 1, 0, user)
    }, 250)
}

function selectUser(id: number) {
    if (selectedUser.value === id) {
        selectedUser.value = 0
        return
    }

    selectedUser.value = id
}

onMounted(async () => {
    const res = await getAllUsers(false)

    if (res.users) {
        // remove guest user from list
        res.users = res.users.filter(u => u.username !== 'guest')
        users.value = res.users
    }

    if (Object.keys(res.settings).length) {
        // loop through settings
        // find keys that match the settingsMap keys
        // and set values

        for (const key in res.settings) {
            if (settingsMap[key]) {
                // @ts-expect-error
                settingsMap[key].value = res.settings[key]
            }
        }
    }
})
</script>

<style lang="scss">
.accountsettings {
    width: 100%;

    /* apply transition to moving elements */
    .list-move,
    .list-leave-active {
        // moving elements
        // eg. when expanding a userinfo card
        transition: all $motion-press ease;
    }

    .list-enter-active {
        // first entrance
        transition: all 0.5s ease;
    }

    .list-enter-from,
    .list-leave-to {
        opacity: 0;
        transform: translateY(15px);
    }

    /* ensure leaving items are taken out of layout flow so that moving
   animations can be calculated correctly. */
    .list-leave-active {
        position: absolute;
    }

    .asettings {
        margin: 0 0 1rem 0;
        padding-bottom: 1rem;
        border-bottom: solid $mem-hairline-w $separator;
    }

    .ahead {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding-right: $smaller;

        > button.adduser {
            padding-right: $medium;
        }
    }

    .h2 {
        padding-left: $smaller;
        font-size: 1.15rem;
        font-weight: bold;
    }

    .usercard {
        width: 100%;
        padding: 1rem;
        padding-bottom: 0;
        margin-top: 1rem;
        // A CARD around two controls, not a control itself: since #137 the
        // toggle and the delete glyph are the buttons, so the card no longer
        // claims the pointer (its padding never did anything) or paints the
        // retired blush hover over everything inside it, the expanded settings
        // included. What it lacked was the shadow — the one framed plate in
        // this panel without one, under a "New user" pill and two switches that
        // all cast one (handDrawnPlates.test.ts). A static shadow, like the
        // toast's: no press and no transition of its own, which would also
        // override the list's move/enter transitions above.
        @include candy-box($mem-panel, $candy-radius);
        @include candy-shadow(3px, 3px);

        .userinfo {
            display: grid;
            grid-template-columns: 1fr max-content;
            align-items: center;
            // gap: 1rem;
            padding-bottom: 1rem;
        }

        // The avatar and the details used to be the row's first two grid
        // cells; they now sit in the toggle, which takes over that layout.
        .user-toggle {
            @include focus-ring;
            font: inherit;
            color: inherit;
            text-align: left;
            display: grid;
            grid-template-columns: max-content 1fr;
            align-items: center;
            width: 100%;
            cursor: pointer;
            border-radius: $candy-radius-sm;
        }

        .details {
            display: flex;
            justify-content: space-between;
            padding-left: 1rem;
            width: 100%;
        }

        .delete {
            @include focus-ring;
            cursor: pointer;
            color: $candy-text;
            margin-left: 1rem;
            transition: all $motion-settle ease;

            &:hover {
                color: $candy-pink-deep;
            }
        }

        .delete {
            height: 1.5rem;
            color: $gray1;

            svg {
                height: 100%;
            }
        }
    }

    .usercard.secondchild {
        margin-top: 1.75rem !important;

        &::before {
            content: '';
            position: absolute;
            top: -1rem;
            left: 45%;
            width: 10%;
            height: 1px;
            background-color: $separator;
        }
    }

    .usercard.selected {
        padding-bottom: 1rem;

        .usettins {
            border-top: solid $mem-hairline-w $separator;
        }
    }

    .usettins {
        padding-top: $small;

        .label {
            color: $gray1;
            font-size: 14px;
            margin-top: $small;
        }

        .togglesetting:last-child {
            padding-bottom: 0;
        }
    }
}
</style>

<!--
CHECKPOINT

TRYING TO KEEP THE CURRENT USER CARD AT THE BEGINNING OF THE USERS LIST
ADDING A BORDER BOTTOM TO THE FIRST CARD
-->
