// AIリーディングAPI（Cloudflare Worker）のベースURL。
// Workerをデプロイしたら、ここを自分のWorkerのURLに書き換えてください。
// 例: "https://tarot-ai-api.<your-subdomain>.workers.dev"
// 空のままの場合は、カードの意味データによる簡易リーディング（フォールバック）が表示されます。
window.TAROT_CONFIG = {
  API_BASE_URL: ""
};
