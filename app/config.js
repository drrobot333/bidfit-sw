// 배포 설정. 비어 있으면 해당 기능은 "준비 중"으로 표시됩니다.
// subscribeEndpoint: Cloudflare Worker 주소 (예: https://bidfit-api.<계정>.workers.dev/subscribe)
// polarCheckout: Polar에서 만든 상품별 체크아웃 링크
window.BIDFIT_CONFIG = {
  subscribeEndpoint: "",
  polarCheckout: {
    pro: "",
    team: ""
  }
};
