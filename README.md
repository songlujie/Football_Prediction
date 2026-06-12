# 竞彩关注值看板

基于体彩官网 `https://www.sporttery.cn/jc/jsq/zqspf/` 的实时数据，抓取并展示：

- 胜平负 / 让球胜平负
- 比分
- 总进球数
- 半全场胜平负

其中：

- `关注值 = 赔率 × 支持率`
- 按当前规则，`关注值 > 1` 默认视为不建议购买

## 本地启动

```bash
npm start
```

默认访问地址：

```bash
http://127.0.0.1:3000
```

## 项目结构

- 后端入口：`server.js`
- 前端页面：`public/index.html`
- 前端脚本：`public/app.js`
- 页面样式：`public/styles.css`

## 健康检查

部署后可访问：

```bash
/health
```

## 外网部署

这个项目不是纯静态站点，不能直接用 GitHub Pages，因为它依赖 Node 服务抓取实时数据。

最省事的方式是：

1. 把项目推到 GitHub
2. 去 [Render](https://render.com/) 登录
3. 新建 `Web Service`
4. 连接你的 GitHub 仓库
5. 如果 Render 识别到 `render.yaml`，直接确认创建
6. 等待部署完成后访问分配的外网域名

如果手动填写，建议这样配：

- Runtime: `Node`
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/health`

## GitHub 推送示例

```bash
git init
git add .
git commit -m "init sporttery dashboard"
git branch -M main
git remote add origin 你的仓库地址
git push -u origin main
```

如果你已经在 GitHub 上先创建好了空仓库，仓库地址通常长这样：

```bash
https://github.com/你的用户名/你的仓库名.git
```

比如：

```bash
git remote add origin https://github.com/yourname/sporttery-dashboard.git
```

## Render 上线最短步骤

1. 在 GitHub 新建一个空仓库
2. 把这个项目推上去
3. 打开 [Render Dashboard](https://dashboard.render.com/)
4. 点击 `New +`
5. 选择 `Blueprint` 或 `Web Service`
6. 连接刚才的 GitHub 仓库
7. 如果看到 `render.yaml`，直接确认创建
8. 等部署完成后，用 Render 分配给你的域名访问

如果你选的是 `Web Service` 而不是 `Blueprint`，就手动填：

- Name: `sporttery-dashboard`
- Runtime: `Node`
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/health`

## 数据来源

- 比赛数据：`getMatchCalculatorV1.qry`
- 支持率数据：`getSupportRateV1.qry`

请求时使用浏览器请求头，并带 `curl` 回退，尽量降低被站点 WAF 拦截的概率。
