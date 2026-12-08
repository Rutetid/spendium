import { Toast } from '@base-ui/react/toast';

/** One global toast manager: callable from mutation callbacks and stores,
 * rendered by <Toaster /> inside Providers. */
export const toastManager = Toast.createToastManager();

export function notify(
  title: string,
  options: { description?: string; undo?: () => void; tone?: 'error' } = {},
) {
  const id = toastManager.add({
    title,
    description: options.description,
    type: options.tone,
    priority: options.tone === 'error' ? 'high' : 'low',
    timeout: options.undo ? 8000 : 4000,
    actionProps: options.undo
      ? {
          children: 'Undo',
          onClick: () => {
            toastManager.close(id);
            options.undo?.();
          },
        }
      : undefined,
  });
  return id;
}
