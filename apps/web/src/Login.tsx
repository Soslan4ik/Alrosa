import { Button, Form, Input, Typography } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { post } from './api';
import { BrandMark } from './BrandMark';
import { useAction } from './common';
import type { User } from './types';
export function Login() {
  const client = useQueryClient();
  const action = useAction();
  return (
    <main className="sign-in">
      <div className="sign-in-panel">
        <header className="sign-in-heading">
          <BrandMark />
          <Typography.Title id="sign-in-title" level={1}>
            Вход в Alrosa
          </Typography.Title>
        </header>
        <Form
          aria-labelledby="sign-in-title"
          layout="vertical"
          onFinish={(values: { email: string; password: string }) =>
            void action.run(async () => {
              const user = await post<User>('/auth/login', values);
              client.setQueryData(['session'], user);
            })
          }
        >
          <Form.Item name="email" label="Email" rules={[{ required: true }, { type: 'email' }]}>
            <Input size="large" autoComplete="username" />
          </Form.Item>
          <Form.Item name="password" label="Пароль" rules={[{ required: true, message: 'Введите пароль.' }]}>
            <Input.Password size="large" autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" size="large" block loading={action.busy}>
            Войти
          </Button>
        </Form>
      </div>
    </main>
  );
}
