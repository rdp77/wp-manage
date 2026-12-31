import { useState } from 'react'
import { api, useAction } from '@/api'
import { TextField } from '@/components/form-fields'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import type { TurnauRecipe } from '../../shared/types'

const NEW = { id: '', name: '', instructions: '' }

/** Writing instructions that a keyword can use. */
export function TurnauRecipesCard({
  path,
  recipes,
  onSaved,
}: {
  path: string
  recipes: TurnauRecipe[]
  onSaved: () => Promise<unknown>
}) {
  const [edited, setEdited] = useState<typeof NEW | null>(null)
  const { busy, error, run } = useAction()
  const remove = (id: string) =>
    run('delete', async () => {
      await api('POST', `${path}/delete-recipe`, { id })
      await onSaved()
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recipes</CardTitle>
        <CardDescription>
          Writing instructions you can choose for a keyword, for example for
          tutorials or reviews.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {recipes.length === 0 && !edited && (
          <p className="text-muted-foreground text-sm">
            No recipes yet. Articles follow the general settings of Turnau.
          </p>
        )}
        <ItemGroup>
          {recipes.map((recipe) => (
            <Item key={recipe.id} variant="outline" role="listitem">
              <ItemContent className="min-w-48">
                <ItemTitle className="flex-wrap">
                  <span className="wrap-anywhere">{recipe.name}</span>
                  {recipe.isDefault && <Badge variant="outline">Default</Badge>}
                </ItemTitle>
                <ItemDescription>{recipe.instructions}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEdited(recipe)}
                >
                  Edit<span className="sr-only"> {recipe.name}</span>
                </Button>
                <ConfirmButton
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  title={`Delete the recipe "${recipe.name}"?`}
                  description="Keywords that use it follow the default recipe from then on."
                  confirmLabel="Delete"
                  destructive
                  onConfirm={() => remove(recipe.id)}
                >
                  Delete<span className="sr-only"> {recipe.name}</span>
                </ConfirmButton>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
        <ErrorNote>{error}</ErrorNote>
        {edited ? (
          <RecipeForm
            key={edited.id}
            path={path}
            recipe={edited}
            onCancel={() => setEdited(null)}
            onSaved={async () => {
              await onSaved()
              setEdited(null)
            }}
          />
        ) : (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => setEdited(NEW)}
          >
            New recipe
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function RecipeForm({
  path,
  recipe,
  onCancel,
  onSaved,
}: {
  path: string
  recipe: typeof NEW
  onCancel: () => void
  onSaved: () => Promise<unknown>
}) {
  const [name, setName] = useState(recipe.name)
  const [instructions, setInstructions] = useState(recipe.instructions)
  const { busy, error, run } = useAction()
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        run('save', async () => {
          await api('POST', `${path}/recipe`, {
            id: recipe.id,
            name,
            instructions,
          })
          await onSaved()
        })
      }}
    >
      <FieldGroup>
        <TextField
          label="Name"
          required
          maxLength={200}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Field>
          <FieldLabel htmlFor="recipe-instructions">Instructions</FieldLabel>
          <Textarea
            id="recipe-instructions"
            required
            rows={8}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
          <FieldDescription>
            For example: Write a step-by-step tutorial. Number every step, and
            end with common mistakes.
          </FieldDescription>
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy !== null}>
            {busy && <Spinner data-icon="inline-start" />}
            Save recipe
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}
