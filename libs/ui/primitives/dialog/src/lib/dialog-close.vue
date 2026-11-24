<script setup lang="ts">
import { DialogClose } from 'reka-ui';

// Nút đóng dialog: reka-ui cấp hành vi click-to-close và role button;
// consumer style qua class/attrs fallthrough (hoặc asChild + Button của lib).
defineOptions({ name: 'EcomaDialogClose' });
</script>

<template>
  <DialogClose>
    <slot />
  </DialogClose>
</template>
