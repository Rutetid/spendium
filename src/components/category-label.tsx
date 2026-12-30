import { cn } from 'cn';
import { baseCategory, categoryColor, type CategoryName } from '@/lib/categories';
import { CATEGORY_ICONS } from '@/lib/category-visuals';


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
  // A custom category wears its base's icon and its own color.
  const Icon = CATEGORY_ICONS[baseCategory(category)];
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
  // A custom category wears its base's icon and its own color.
  const Icon = CATEGORY_ICONS[baseCategory(category)];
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
