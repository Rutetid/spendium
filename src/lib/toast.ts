import { Toast } from '@base-ui/react/toast';

/** One global toast manager: callable from mutation callbacks and stores,
 * rendered by <Toaster /> inside Providers. */
export const toastManager = Toast.createToastManager();

export function notify(
  title: string,
  options: {
    description?: string;
    undo?: () => void;
    tone?: 'error';
    /** A second choice beside Undo ("Just this one"). Closes the toast. */
    action?: { label: string; onClick: () => void };
    /** Runs when the toast goes for any reason (timeout, dismiss, Undo). */
    onClose?: () => void;
  } = {},
) {
  const id = toastManager.add({
    title,
    description: options.description,
    type: options.tone,
    priority: options.tone === 'error' ? 'high' : 'low',
    timeout: options.action ? 10000 : options.undo ? 8000 : 4000,
    onClose: options.onClose,
    data: options.action
      ? {
          secondary: {
            label: options.action.label,
            onClick: () => {
              options.action?.onClick();
              toastManager.close(id);
            },
          },
        }
      : undefined,
    actionProps: options.undo
      ? {
          children: 'Undo',
          onClick: () => {
            // Undo first, so an onClose that commits sees it was undone.
            options.undo?.();
            toastManager.close(id);
          },
        }
      : undefined,
  });
  return id;
}
