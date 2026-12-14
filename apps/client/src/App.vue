<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app';
import { useAppStore } from './stores/app';

onLaunch(() => {
  const store = useAppStore();
  store.bootstrap();
});
</script>

<style lang="scss">
page {
  background-color: #f5f7fb;
  color: #1e293b;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', 'Microsoft YaHei', sans-serif;
  font-size: 28rpx;
  box-sizing: border-box;
}

view,
text,
scroll-view,
input,
textarea,
button {
  box-sizing: border-box;
}

button::after {
  border: none;
}

.dark-page {
  background-color: #0f172a !important;
  color: #f1f5f9 !important;
}
</style>
