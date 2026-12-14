import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Alert, Button, Card, Input, Label, TextField } from "@heroui/react";
import "../styles.css";
import { EyeIcon, EyeOffIcon, LockIcon, UserIcon } from "../icons.jsx";
import { ThemeToggle } from "../components/ui.jsx";

function SignIn() {
  const reason = new URLSearchParams(location.search).get("error");
  const [reveal, setReveal] = useState(false);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-5">
      <div className="fixed end-4 top-4">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-sm border border-separator/80 bg-surface/85 shadow-xl backdrop-blur">
        <Card.Header className="items-center gap-2 p-6 pb-2 text-center">
          <img alt="" className="size-11 rounded-xl shadow-sm" src="./assets/library-mark.svg" />
          <Card.Title className="mt-2 text-xl font-semibold tracking-tight">登录我的提示词库</Card.Title>
          <Card.Description className="text-sm text-muted">Prompt · Skill · MCP</Card.Description>
        </Card.Header>
        <Card.Content className="p-6 pt-4">
          <form action="./signin" className="flex flex-col gap-4" method="post">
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
              <Label className="flex items-center gap-1.5">
                <UserIcon size={14} />
                用户名
              </Label>
              <Input autoCapitalize="none" autoComplete="username" className="w-full" maxLength={200} placeholder="输入用户名" spellCheck={false} />
            </TextField>
            <TextField isRequired className="w-full" fullWidth name="password" type={reveal ? "text" : "password"} variant="secondary">
              <Label className="flex items-center gap-1.5">
                <LockIcon size={14} />
                密码
              </Label>
              <div className="relative w-full">
                <Input autoComplete="current-password" className="w-full pe-16" maxLength={512} placeholder="输入密码" />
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
            <Button className="mt-1" fullWidth type="submit">
              登录
            </Button>
          </form>
        </Card.Content>
      </Card>
      <p className="text-center text-xs text-muted">CozyWeb 私人提示词库</p>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <SignIn />
  </StrictMode>,
);
