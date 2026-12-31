import type { ComponentProps } from 'react'
import { UpdatableItem } from '@/components/updatable-item'
import type { ThemeStatus } from '../../shared/types'

export const ThemeItem = ({
  theme,
  ...actions
}: { theme: ThemeStatus } & Pick<
  ComponentProps<typeof UpdatableItem>,
  'disabled' | 'onUpdate' | 'onAutoUpdate' | 'onRestore'
>) => <UpdatableItem id={theme.slug} kind="theme" item={theme} {...actions} />
