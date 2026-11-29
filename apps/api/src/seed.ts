import { Database } from './db';
import { hashPassword } from './auth';
export async function seed(): Promise<void> {
  const db = new Database();
  await db.$connect();
  try {
    const password = process.env.SEED_PASSWORD;
    if (!password || password.length < 6)
      throw new Error('Задайте SEED_PASSWORD длиной не менее 6 символов.');
    for (const account of [
      { email: 'admin@alrosa.ru', name: 'Администратор', role: 'ADMIN' as const },
      { email: 'eco@alrosa.ru', name: 'Экономист', role: 'ECONOMIST' as const },
      { email: 'dir@alrosa.ru', name: 'Руководитель', role: 'APPROVER' as const },
    ])
      await db.user.upsert({
        where: { email: account.email },
        create: { ...account, passwordHash: hashPassword(password) },
        update: {},
      });
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  void seed().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
