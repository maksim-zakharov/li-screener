import { cn } from '@/lib/utils'

interface TelegramSetupGuideProps {
  /** Доп. класс */
  className?: string
}

/**
 * Инструкция: как узнать Telegram User ID и получить Bot Token.
 */
export function TelegramSetupGuide({ className }: TelegramSetupGuideProps) {
  return (
    <div className={cn('space-y-3 text-sm leading-relaxed text-muted-foreground', className)}>
      <div>
        <div className="mb-1.5 font-medium text-foreground">Bot Token</div>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            Откройте{' '}
            <a
              href="https://t.me/BotFather"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[#2962ff] underline-offset-2 hover:underline"
            >
              @BotFather
            </a>{' '}
            в Telegram.
          </li>
          <li>
            Отправьте команду <span className="font-mono text-foreground">/newbot</span> и следуйте
            подсказкам (имя и username бота).
          </li>
          <li>
            BotFather пришлёт токен вида{' '}
            <span className="font-mono text-foreground">123456:AAH...</span> — вставьте его в поле
            выше.
          </li>
        </ol>
      </div>

      <div>
        <div className="mb-1.5 font-medium text-foreground">User ID</div>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            Откройте{' '}
            <a
              href="https://t.me/userinfobot"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[#2962ff] underline-offset-2 hover:underline"
            >
              @userinfobot
            </a>{' '}
            и нажмите Start — бот покажет ваш числовой Id.
          </li>
          <li>Скопируйте Id в поле «Telegram User ID».</li>
          <li>
            Обязательно напишите своему боту любое сообщение (например{' '}
            <span className="font-mono text-foreground">/start</span>), иначе он не сможет слать
            уведомления.
          </li>
        </ol>
      </div>
    </div>
  )
}
