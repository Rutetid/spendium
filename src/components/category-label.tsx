import { cn } from 'cn';
import { baseCategory, categoryColor, customCategory, type CategoryName, type CustomIconName } from '@/lib/categories';
import { CATEGORY_ICONS, CUSTOM_ICONS } from '@/lib/category-visuals';

/** A custom category wears its chosen icon, else its base's. */
function iconName(category: CategoryName): { custom: CustomIconName | null; base: ReturnType<typeof baseCategory> } {
  const own = customCategory(category)?.icon as CustomIconName | null | undefined;
  return { custom: own && own in CUSTOM_ICONS ? own : null, base: baseCategory(category) };
}


export function CategoryDot({ category, className }: { category: CategoryName; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', className)}
      style={{ backgroundColor: categoryColor(category) }}
    />
  );
}

/** Category as dot + name (color never travels alone). `icon` swaps the dot
 * for the category's icon tinted in its color, for pickers. */
export function CategoryLabel({
  category,
  icon = false,
  className,
}: {
  category: CategoryName;
  icon?: boolean;
  className?: string;
}) {
  const { custom, base } = iconName(category);
  const Icon = custom ? CUSTOM_ICONS[custom] : CATEGORY_ICONS[base];
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      {icon ? (
        <Icon
          aria-hidden
          className="size-3.5 shrink-0"
          strokeWidth={1.8}
          style={{ color: categoryColor(category) }}
        />
      ) : (
        <CategoryDot category={category} />
      )}
      <span className="truncate">{category}</span>
    </span>
  );
}

/** The category's icon on a soft tint of its own color: the anchor for a
 * list row or a sheet header. Color never travels alone (the name is always
 * next to it). */
export function CategoryTile({
  category,
  size = 32,
  className,
}: {
  category: CategoryName;
  size?: number;
  className?: string;
}) {
  const { custom, base } = iconName(category);
  const Icon = custom ? CUSTOM_ICONS[custom] : CATEGORY_ICONS[base];
  const color = categoryColor(category);
  return (
    <span
      aria-hidden
      className={cn('grid shrink-0 place-items-center rounded-lg', className)}
      style={{
        width: size,
        height: size,
        background: `color-mix(in oklab, ${color} 14%, transparent)`,
      }}
    >
      <Icon style={{ color, width: size * 0.5, height: size * 0.5 }} strokeWidth={1.8} />
    </span>
  );
}
