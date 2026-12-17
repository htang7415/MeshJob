# MeshJob

[English](README.md) | 中文

免费、数据只存在本地的 Chrome 扩展，用于美国科技岗位求职：更早发现职位、自动填写申请、跟踪进度。它不会替你提交申请，不用 AI 也能使用。

## 安装

MeshJob 仅通过 [Chrome Web Store](https://chromewebstore.google.com/detail/meshjob/ejphpcocabofmdjhogoncfoamffeoloa) 分发（Chrome 120 及以上）。GitHub 不提供发行包。

## 设置

1. 固定 MeshJob 图标，点击图标打开侧边栏。首次打开时，阅读简短的数据说明，选择 **Agree and continue**，然后打开 **Dashboard**。
2. 在 **Discover → Preferences** 设置目标职位和筛选条件。
3. 在 **Profile** 填写个人信息，在 **Documents** 上传简历 PDF，在 **Answers** 保存常用回答。

申请表里的标准声明默认不会自动确认。可在 **Profile → Answers** 开启 **Auto-confirm standard application attestations**。

## 日常使用

1. 在 **Discover** 浏览来自雇主公开招聘平台、招聘网站和受支持订阅源的职位，打开官方招聘页面。
2. 进入申请表后打开侧边栏，点 **Autofill**。处理 **Needs you** 里的项目，检查表单，由你自己提交。
3. 提交后在侧边栏确认 **Submitted?**，之后在 **Tracker** 跟踪进度。

## 更新与数据迁移

Chrome Web Store 会自动更新 MeshJob。

从旧的未打包安装迁移到商店版时，扩展 ID 可能不同，本地数据不会自动迁移。先在旧版通过 **Settings → Data → Back up** 备份（更早的版本在 **Profile → Local data**），再在商店版通过 **Settings → Data → Restore** 选择 ZIP 后自动验证并恢复。确认 Tracker、Profile 和简历完整后，再移除旧版。不要在备份前卸载旧版：卸载会删除该扩展的本地数据。

## 可选功能

- **Claude**：在 **Settings → Claude → Set key** 填入你自己的 API key，用于职位匹配和回答建议，费用由 Anthropic 直接向你收取。[详情](docs/integrations.md#claude)
- **邮件**：在 **Settings → Email → Connect email** 以只读方式连接 Gmail/Outlook，也可以通过 **Tracker → More actions → Add email** 粘贴邮件。[详情](docs/integrations.md#email)

## 隐私

MeshJob 将数据保存在 Chrome 中，无需 MeshJob 账号，也没有 MeshJob 服务器或使用统计。启用可选集成后，扩展会联系邮件服务商或 Anthropic。[隐私政策](PRIVACY.md)（英文）

## 更多

[使用说明](docs/usage.md)（英文） · [集成](docs/integrations.md)（英文） · [许可证](LICENSE)

GitHub 用于公开文档、[隐私政策](PRIVACY.md)和[问题反馈](https://github.com/htang7415/MeshJob/issues)。
