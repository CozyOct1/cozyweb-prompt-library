import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Alert, Button, Input, Label, TextField } from "@heroui/react";
import "../styles.css";
import { EyeIcon, EyeOffIcon, LockIcon, UserIcon } from "../icons.jsx";
import { ThemeToggle } from "../components/ui.jsx";

function SignIn() {
  const reason = new URLSearchParams(location.search).get("error");
  const [reveal, setReveal] = useState(false);

  return (
    <div className="pl-signin">
      <aside aria-hidden="true" className="pl-signin-cover">
        <div className="pl-cover-brand">
          <img alt="" src="./assets/library-mark.svg" />
          <span>CozyWeb · Prompt Library</span>
        </div>

        <div className="pl-cover-center">
          <p className="pl-cover-kicker">Private Prompt Index</p>
          <h1 className="pl-cover-title">
            我的
            <br />
            <em>提示词</em>库
          </h1>
          <p className="pl-cover-note">
            收好常用的提示词、Skill 与 MCP，需要时打开、填入变量、一键复制。
          </p>
          <div className="pl-cover-index">
            <div className="pl-cover-index-row">
              <span>01</span>
              <span>Prompt</span>
              <span>提示词与图像样张</span>
            </div>
            <div className="pl-cover-index-row">
              <span>02</span>
              <span>Skill</span>
              <span>技能安装提示词</span>
            </div>
            <div className="pl-cover-index-row">
              <span>03</span>
              <span>MCP</span>
              <span>服务配置提示词</span>
            </div>
          </div>
        </div>

        <div className="pl-cover-foot">prompts.cozyweb.cloud</div>
      </aside>

      <section className="pl-signin-side">
        <div className="pl-signin-top">
          <div className="pl-signin-mobile-brand">
            <img alt="" src="./assets/library-mark.svg" />
            <span>我的提示词库</span>
          </div>
          <span className="pl-signin-top-label">Secure Area · 私人资料库</span>
          <ThemeToggle />
        </div>

        <div className="pl-signin-body">
          <div className="pl-signin-sheet">
            <p className="pl-eyebrow">Sign In · 登录</p>
            <h2 className="pl-signin-title">进入资料库</h2>
            <p className="pl-signin-desc">使用你的 CozyWeb 账号继续。</p>

            <form action="./signin" className="pl-signin-form" method="post">
              {reason ? (
                <Alert status="danger">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>登录失败</Alert.Title>
                    <Alert.Description>
                      {reason === "limit" ? "登录尝试过多，请稍后再试。" : "用户名或密码有误，请重试。"}
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : null}
              <TextField isRequired className="w-full" fullWidth name="username" type="text" variant="secondary">
                <Label className="pl-signin-label">
                  <UserIcon size={14} />
                  用户名
                </Label>
                <Input
                  autoCapitalize="none"
                  autoComplete="username"
                  className="w-full"
                  maxLength={200}
                  placeholder="输入用户名"
                  spellCheck={false}
                />
              </TextField>
              <TextField
                isRequired
                className="w-full"
                fullWidth
                name="password"
                type={reveal ? "text" : "password"}
                variant="secondary"
              >
                <Label className="pl-signin-label">
                  <LockIcon size={14} />
                  密码
                </Label>
                <div className="relative w-full">
                  <Input
                    autoComplete="current-password"
                    className="w-full pe-16"
                    maxLength={512}
                    placeholder="输入密码"
                  />
                  <Button
                    className="absolute end-1 top-1/2 -translate-y-1/2"
                    size="sm"
                    variant="ghost"
                    onPress={() => setReveal((value) => !value)}
                  >
                    {reveal ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
                    {reveal ? "隐藏" : "显示"}
                  </Button>
                </div>
              </TextField>
              <Button className="pl-signin-submit" fullWidth type="submit">
                登录
              </Button>
            </form>
          </div>
        </div>

        <p className="pl-signin-foot">CozyWeb 私人提示词库</p>
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <SignIn />
  </StrictMode>,
);
