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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  CUSTOM_CATEGORY_LIMIT,
  CUSTOM_COLORS,
  CUSTOM_ICON_NAMES,
  CUSTOM_NAME_MAX,
  customNameProblem,
  type CategoryType,
  type CustomCategory,
  type CustomIconName,
} from '@/lib/categories';
import { CATEGORY_ICONS, CUSTOM_ICONS } from '@/lib/category-visuals';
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
      <DialogContent
        // Phones: a sheet from the bottom edge, thumb-reachable, scrolls if tall.
        className="max-h-[92dvh] overflow-y-auto sm:max-w-md max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:data-starting-style:translate-y-8 max-sm:data-starting-style:scale-100 max-sm:data-ending-style:translate-y-8 max-sm:data-ending-style:scale-100"
      >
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
  const { list, create, update, remove } = useCustomCategories();
  const [name, setName] = useState(editing?.name ?? initialName.trim());
  const [base, setBase] = useState<CategoryType | null>(editing?.base ?? null);
  const [color, setColor] = useState(
    editing?.color ?? CUSTOM_COLORS[list.length % CUSTOM_COLORS.length]!,
  );
  const [description, setDescription] = useState(editing?.description ?? '');
  const [icon, setIcon] = useState<CustomIconName | null>(
    (editing?.icon as CustomIconName | null | undefined) ?? null,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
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
    const input = { name: name.trim(), base, color, icon, description: description.trim() || null };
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
            ? `You already have ${CUSTOM_CATEGORY_LIMIT}, the most for now. Delete one on the Categories page to make another.`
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

          <Field label="Icon and color">
            <div className="flex items-center gap-3">
              <IconPicker value={icon} onChange={setIcon} color={color} fallback={base ?? 'Other'} />
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color">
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

      <DialogFooter className="flex-row items-center justify-end pb-[max(0.875rem,env(safe-area-inset-bottom))]">
        {editing &&
          (confirmDelete ? (
            <div className="mr-auto flex items-center gap-2">
              <span className="text-[12px] text-muted-foreground">Move payments to {editing.base}?</span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={async () => {
                  if (await remove(editing)) onDone(null);
                }}
              >
                Delete
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto text-destructive hover:text-destructive"
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
          ))}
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

/** The icon as a small dropdown: the current one on the trigger, the grid
 * only when asked for. "Default" wears the icon of what it's treated as. */
function IconPicker({
  value,
  onChange,
  color,
  fallback,
}: {
  value: CustomIconName | null;
  onChange: (icon: CustomIconName | null) => void;
  color: string;
  fallback: CategoryType;
}) {
  const [open, setOpen] = useState(false);
  const pick = (next: CustomIconName | null) => {
    onChange(next);
    setOpen(false);
  };
  const FallbackIcon = CATEGORY_ICONS[fallback];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Choose an icon"
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-[6px] border border-input px-2.5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-raised dark:bg-input/30"
      >
        {value ? (
          <IconGlyph name={value} color={color} />
        ) : (
          <FallbackIcon className="size-4" strokeWidth={1.8} style={{ color }} />
        )}
        <ChevronDown className="size-3.5 text-muted-foreground" strokeWidth={1.8} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-1.5">
        <div className="grid grid-cols-8 gap-0.5" role="radiogroup" aria-label="Icon">
          <button
            type="button"
            role="radio"
            aria-checked={value === null}
            aria-label={`Default (${fallback})`}
            title={`Default (${fallback})`}
            onClick={() => pick(null)}
            className={cn(iconCell, 'border-dashed border-border-strong', value === null && selectedCell)}
          >
            <FallbackIcon className="size-4" strokeWidth={1.8} style={{ color: value === null ? color : undefined }} />
          </button>
          {CUSTOM_ICON_NAMES.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={n}
              title={n}
              onClick={() => pick(n)}
              className={cn(iconCell, 'border-transparent', value === n && selectedCell)}
            >
              <IconGlyph name={n} color={value === n ? color : undefined} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function IconGlyph({ name, color }: { name: CustomIconName; color?: string }) {
  const Icon = CUSTOM_ICONS[name];
  return <Icon className="size-4" strokeWidth={1.8} style={{ color }} />;
}

const iconCell =
  'grid size-9 place-items-center rounded-md border outline-none transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring';
const selectedCell = 'border-solid border-foreground/60 bg-raised';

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
