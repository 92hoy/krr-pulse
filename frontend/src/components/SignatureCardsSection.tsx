import type { ArenaActions } from '../hooks/useBrokerArena';
import type { ArenaState } from '../types/brokerArena';
import { KafkaReplayCard } from './cards/KafkaReplayCard';
import { RabbitDlqCard } from './cards/RabbitDlqCard';
import { RedisSpikeCard } from './cards/RedisSpikeCard';

export function SignatureCardsSection({
  state,
  actions,
  onOpenDlq,
}: {
  state: ArenaState;
  actions: ArenaActions;
  onOpenDlq: () => void;
}) {
  return (
    <section aria-labelledby="signature-title">
      <div className="mb-3 px-1">
        <h2 id="signature-title" className="text-lg font-semibold text-white">
          시그니처 강점 체험존
        </h2>
        <p className="text-sm text-slate-400">속도만으로는 보이지 않는, 각 브로커가 설계상 잘하는 일을 직접 실행해 봅니다.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <KafkaReplayCard kafka={state.kafka} onReplay={actions.kafkaReplay} />
        <RedisSpikeCard redis={state.redis} onSpike={actions.redisSpike} />
        <RabbitDlqCard
          rabbit={state.rabbit}
          onPoison={actions.rabbitPoison}
          onReplay={actions.dlqReplay}
          onOpenDrawer={onOpenDlq}
        />
      </div>
    </section>
  );
}
