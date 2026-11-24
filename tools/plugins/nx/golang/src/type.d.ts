export interface NxGoPluginOptions {
  /**
   * Nếu true, plugin không yêu cầu Go CLI đã cài đặt để tính project graph.
   *
   * Lưu ý: khi Go không có mặt, plugin không phát hiện được dependency
   * giữa các Go projects và đây là nguồn hiểu nhầm graph.
   */
  skipGoDependencyCheck?: boolean;
}
