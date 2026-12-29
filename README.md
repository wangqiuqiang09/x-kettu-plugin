# gitlab-kettu

基于 [KettuAI/plugins](https://github.com/KettuAI/plugins) 中 GitLab 插件（提交 `e2f6778`）改进的 Kettu 插件，增加合并请求评审能力。原插件与本次改动均采用 MIT 许可，见 `LICENSE`。

## 功能

在保留原有议题、合并请求、流水线查看能力的基础上，新增以下能力：

- 合并请求详情页提供“评审”入口。
- 评审页支持总评、查看差异并选择行发表行内评论、查看讨论、回复讨论、解决与重开讨论。
- 提交前预览请求内容，支持取消；版本、SHA、路径或行号变化时拒绝提交并提示刷新。
- 新增四个工具：`list_discussions`、`create_discussion`、`reply_discussion`、`set_discussion_resolved`。保留 `add_comment`。
- 写入需要 GitLab 个人访问令牌具备 `api` 权限，只读查看使用 `read_api`。

## 目录

| 路径 | 内容 |
| --- | --- |
| `gitlab/` | Kettu 插件目录，包含 `plugin.json`、`sh.kettu/main.js`、图标与说明 |
| `test/gitlab.test.mjs` | GitLab 插件测试 |
| `test/gitlab-review.test.mjs` | 评审功能测试 |
| `test-support/` | 测试辅助代码 |
| `types/` | Kettu 插件类型声明 |

## 在 Kettu 中使用

在 **Marketplace › Installed › Plugins › Add plugin** 中选择本地 `gitlab` 文件夹加载插件。在合并请求详情页点击“评审”进入评审页。

## 测试

```powershell
npm test
npm run typecheck
```

`npm run typecheck` 需要可用的 `tsc`。
