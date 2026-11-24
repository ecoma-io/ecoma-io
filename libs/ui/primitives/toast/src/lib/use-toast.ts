// Re-export hook quản lý toast của reka-ui dưới tên API của Ecoma: gọi ở
// component CON của ToastProvider để lấy { toasts, add, close, update }.
export {
  useToastManager as useToast,
  type UseToastManagerReturn as UseToastReturn,
} from 'reka-ui';
