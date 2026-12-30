'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { cn } from 'cn';
import { CategoryLabel } from '@/components/category-label';
import { CategoryPicker } from '@/components/category-picker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  CUSTOM_CATEGORY_LIMIT,
  CUSTOM_COLORS,
  CUSTOM_NAME_MAX,
  customNameProblem,
  type CategoryType,
  type CustomCategory,
} from '@/lib/categories';
import { useCustomCategories } from '@/hooks/use-custom-categories';

/**
 * Make or edit one of the user's own categories: a name, the built-in it
 * counts like (totals, "how cuttable", icon), a color, and an optional line
 * telling the AI what belongs there. Without that line the AI never picks it.
 */
export function CustomCategoryDialog({
  open,
  onOpenChange,
  editing,
  initialName = '',
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The category to edit; omitted to make a new one. */
  editing?: CustomCategory;
  /** Prefills the name (what was typed into the picker's search). */
  initialName?: string;
  onSaved?: (category: CustomCategory) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Remounts per open, so the form starts from the right values. */}
        {open && (
          <Form
            editing={editing}
            initialName={initialName}
            onDone={(saved) => {
              onOpenChange(false);
              if (saved) onSaved?.(saved);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Form({
  editing,
  initialName,
  onDone,
}: {
  editing?: CustomCategory;
  initialName: string;
  onDone: (saved: CustomCategory | null) => void;
}) {
  const { list, create, update } = useCustomCategories();
  const [name, setName] = useState(editing?.name ?? initialName.trim());
  const [base, setBase] = useState<CategoryType | null>(editing?.base ?? null);
  const [color, setColor] = useState(
    editing?.color ?? CUSTOM_COLORS[list.length % CUSTOM_COLORS.length]!,
  );
  const [description, setDescription] = useState(editing?.description ?? '');
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  const full = !editing && list.length >= CUSTOM_CATEGORY_LIMIT;
  const nameProblem = customNameProblem(name, list, editing?.id);
  const ready = !full && !nameProblem && base !== null && !saving;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!ready || base === null) return;
    setSaving(true);
    const input = { name: name.trim(), base, color, description: description.trim() || null };
    if (editing) {
      const ok = await update(editing.id, input);
      setSaving(false);
      if (ok) onDone({ ...editing, ...input });
    } else {
      const made = await create(input);
      setSaving(false);
      if (made) onDone(made);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{editing ? `Edit ${editing.name}` : 'New category'}</DialogTitle>
        <DialogDescription>
          {full
            ? `You already have ${CUSTOM_CATEGORY_LIMIT}, the most for now. Delete one on the Rules page to make another.`
            : 'It shows as its own category everywhere, like Pets or Hostel mess.'}
        </DialogDescription>
      </DialogHeader>

      {!full && (
        <>
          <Field label="Name" error={name || touched ? nameProblem : null}>
            <Input
              autoFocus
              value={name}
              maxLength={CUSTOM_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              placeholder="Pets, Hostel mess, Cigarettes…"
            />
          </Field>

          <Field
            label="Treat it as"
            hint="Decides whether it adds to Spent, Income or Invested, and how cuttable it is."
            error={touched && base === null ? 'Pick one.' : null}
          >
            <CategoryPicker
              value={base}
              onSelect={(next) => setBase(next as CategoryType)}
              builtInOnly
              triggerLabel="Treat it as"
              triggerClassName="flex h-8 w-full items-center justify-between gap-2 rounded-[6px] border border-input px-2.5 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              {base ? (
                <CategoryLabel category={base} icon />
              ) : (
                <span className="text-muted-foreground">Choose a category</span>
              )}
              <ChevronDown className="size-3.5 text-muted-foreground" strokeWidth={1.8} />
            </CategoryPicker>
          </Field>

          <Field label="Color">
            <div className="flex gap-2" role="radiogroup" aria-label="Color">
              {CUSTOM_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  role="radio"
                  aria-checked={color === swatch}
                  aria-label={swatch}
                  onClick={() => setColor(swatch)}
                  className={cn(
                    'size-6 rounded-full outline-none ring-offset-2 ring-offset-popover transition-[box-shadow] focus-visible:ring-2 focus-visible:ring-ring',
                    color === swatch && 'ring-2 ring-foreground/70',
                  )}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          </Field>

          <Field
            label="What goes here (optional)"
            hint="The AI sorts new uploads into it using this. Leave it empty to only use it by hand."
          >
            <Input
              value={description}
              maxLength={120}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Supertails, Heads Up For Tails, vet visits"
            />
          </Field>
        </>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onDone(null)}>
          {full ? 'Close' : 'Cancel'}
        </Button>
        {!full && (
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save' : 'Create'}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-[12px] font-medium text-muted-foreground">{label}</span>
      {children}
      {error ? (
        <span className="text-[12px] text-destructive">{error}</span>
      ) : hint ? (
        <span className="text-[12px] text-subtle">{hint}</span>
      ) : null}
    </div>
  );
}
