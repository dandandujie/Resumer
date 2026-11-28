# Homebrew Cask for Resumer
#
# 使用方式：
#   1. 新建一个 tap 仓库，名字形如 `homebrew-reseumer`（GitHub repo 必须以 `homebrew-` 前缀）。
#   2. 把本文件放到 tap 仓库的 `Casks/reseumer.rb`。
#   3. 每次发 release 后，更新下面的 `version` 和 `sha256`：
#        shasum -a 256 Resumer_<version>_aarch64.dmg
#   4. 用户安装：
#        brew tap dandandujie/reseumer
#        brew install --cask reseumer
#
# Homebrew 安装后会自动清除 quarantine，用户无需再跑 `xattr -cr`。

cask "reseumer" do
  version "0.7.1"
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"

  url "https://github.com/dandandujie/Reseumer/releases/download/v#{version}/Resumer_#{version}_aarch64.dmg"
  name "Resumer"
  desc "Local-first job search and resume workspace built with nsh"
  homepage "https://github.com/dandandujie/Reseumer"

  depends_on arch: :arm64
  depends_on macos: ">= :sonoma"

  app "Resumer.app"

  zap trash: [
    "~/Library/Application Support/com.reseumer.desktop.nsh",
    "~/Library/Caches/com.reseumer.desktop.nsh",
    "~/Library/Preferences/com.reseumer.desktop.nsh.plist",
    "~/Library/Saved Application State/com.reseumer.desktop.nsh.savedState",
  ]
end
