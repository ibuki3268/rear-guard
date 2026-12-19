// 入口。?debug=2 のときだけ展示品ビューア（確認用）を、それ以外はゲーム本体を読み込む。
// どちらも動的 import なので、通常のプレイでビューアのコードは読み込まれない。
import { loadConfig } from './config'

const config = loadConfig(window.location.search)

if (config.debugLevel >= 2) {
  void import('./debug/viewer').then(({ startExhibitViewer }) => startExhibitViewer(config))
} else {
  void import('./main')
}
