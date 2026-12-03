import type { BrokerId } from '../types/brokerArena';

/**
 * Condensed from the real backend (backend/src/main/java/com/krrpulse/…).
 * Error handling, logging and metrics are trimmed so each snippet shows only
 * the broker API calls that make the feature work.
 */
export interface Snippet {
  id: string;
  title: string;
  summary: string;
  file: string;
  code: string;
}

export interface BrokerSnippets {
  broker: BrokerId;
  client: string;
  intro: string;
  snippets: Snippet[];
}

const SRC = 'backend/src/main/java/com/krrpulse/';

export const SNIPPETS: BrokerSnippets[] = [
  {
    broker: 'KAFKA',
    client: 'org.apache.kafka:kafka-clients',
    intro: '3개 파티션 토픽에 발행하고, 수동 커밋 컨슈머가 poll 배치를 처리한 뒤 오프셋을 커밋합니다.',
    snippets: [
      {
        id: 'kafka-basic',
        title: '발행 · 소비 (레이스)',
        summary: 'acks=1 프로듀서로 보내고, 컨슈머는 배치를 모두 처리한 다음 commitAsync로 오프셋을 커밋합니다.',
        file: SRC + 'kafka/KafkaLane.java',
        code: `Properties pp = new Properties();
pp.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrap);
pp.put(ProducerConfig.ACKS_CONFIG, "1");
pp.put(ProducerConfig.LINGER_MS_CONFIG, 2);
KafkaProducer<String, String> producer = new KafkaProducer<>(pp);

// 주문 ID를 key로 보내 같은 주문은 같은 파티션으로
producer.send(new ProducerRecord<>("krr.race.orders", msg.orderId(), msg.encode()),
        (md, ex) -> offsetLog.record(msg.seq(), md.partition(), md.offset()));

// 컨슈머: 자동 커밋 끄고, 배치 처리 후 커밋
cp.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
cp.put(ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 500);
consumer.assign(partitions);
while (running) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(20));
    records.forEach(rec -> workers.execute(() -> process(rec)));   // 워커 풀에서 병렬 처리
    awaitBatch();
    consumer.commitAsync();
}`,
      },
      {
        id: 'kafka-replay',
        title: '재처리 · 오프셋 seek',
        summary: '그룹 없는 별도 컨슈머가 파티션별 시작 오프셋으로 되감아 읽습니다. 레이스 그룹의 커밋은 그대로입니다.',
        file: SRC + 'kafka/KafkaReplay.java',
        code: `Map<Integer, long[]> ranges = offsetLog.rangesFrom(fromOffset); // 파티션 → [시작, 끝]

try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(props)) {
    consumer.assign(partitions);
    for (TopicPartition tp : partitions) {
        consumer.seek(tp, ranges.get(tp.partition())[0]);   // 되감기
    }
    while (!allPartitionsDone()) {
        for (ConsumerRecord<String, String> rec : consumer.poll(Duration.ofMillis(50))) {
            if (rec.offset() <= ranges.get(rec.partition())[1]) found.add(rec);
        }
    }
}
// 로그는 retention 기간 동안 남아 있으므로 요청한 범위를 전부 다시 읽을 수 있음`,
      },
      {
        id: 'kafka-spike',
        title: '스파이크 · 로그 보존',
        summary: '10,000건을 몰아 보내도 소비된 레코드는 로그에서 지워지지 않습니다. 끝 오프셋 차이가 곧 보존 건수입니다.',
        file: SRC + 'kafka/KafkaSpike.java',
        code: `Map<TopicPartition, Long> before = consumer.endOffsets(tps);

for (int i = 0; i < count; i++) {
    producer.send(new ProducerRecord<>("krr.spike", Integer.toString(i),
            runId + "|" + i + "|" + System.nanoTime()));   // 발행 시각을 실어 지연 측정
}
producer.flush();

while (consumed < count) {
    for (ConsumerRecord<String, String> r : consumer.poll(Duration.ofMillis(50))) {
        stats.recordConsumed(sentNanos(r), System.nanoTime());
    }
}

long retained = sum(consumer.endOffsets(tps)) - sum(before);  // 소비 후에도 전부 로그에 남음`,
      },
      {
        id: 'kafka-dlq',
        title: '장애 격리 · retry 토픽 → DLT',
        summary: 'Kafka에는 DLQ 기능이 없어서 컨슈머가 실패 건을 retry 토픽에 다시 보내고, 3회 실패하면 DLT로 보냅니다.',
        file: SRC + 'kafka/KafkaPoison.java',
        code: `// 메인 토픽과 retry 토픽을 같이 구독
consumer.assign(List.of(new TopicPartition("krr.poison.orders", 0),
                        new TopicPartition("krr.poison.orders.retry", 0)));

void handle(ConsumerRecord<String, String> rec) {
    int retry = intHeader(rec, "x-retry-count");
    switch (ledger.handle(order, retry)) {
        case SUCCESS -> { }
        case RETRY -> scheduler.schedule(                    // 40 · 80 · 120ms 백오프
                () -> send("krr.poison.orders.retry", order, retry + 1),
                backoffMs(retry), TimeUnit.MILLISECONDS);
        case QUARANTINE -> send("krr.poison.orders.DLT", order, retry);
    }
}

void send(String topic, PoisonOrder order, int retry) {
    ProducerRecord<String, String> rec = new ProducerRecord<>(topic, order.orderId(), order.encode());
    rec.headers().add("x-retry-count", Integer.toString(retry).getBytes(UTF_8));
    producer.send(rec);
}`,
      },
    ],
  },
  {
    broker: 'REDIS_STREAMS',
    client: 'io.lettuce:lettuce-core',
    intro: '스트림에 XADD하고, 컨슈머 그룹이 XREADGROUP으로 읽은 뒤 XACK합니다. ACK 전까지는 PEL에 남습니다.',
    snippets: [
      {
        id: 'redis-basic',
        title: '발행 · 소비 (레이스)',
        summary: 'XADD로 넣고 컨슈머 그룹이 XREADGROUP으로 배치를 읽은 뒤 한 번에 XACK합니다.',
        file: SRC + 'redis/RedisLane.java',
        code: `// 그룹 생성 (스트림이 없으면 MKSTREAM)
admin.xgroupCreate(XReadArgs.StreamOffset.from("krr:race:orders", "$"), "krr-race",
        XGroupCreateArgs.Builder.mkstream());

// 발행
publisher.xadd("krr:race:orders", XAddArgs.Builder.maxlen(100_000).approximateTrimming(),
        "m", msg.encode());

// 소비: 아직 아무도 안 읽은 항목(>)을 최대 500건씩
Consumer<String> me = Consumer.from("krr-race", "race-consumer-1");
while (running) {
    List<StreamMessage<String, String>> batch = reader.xreadgroup(me,
            XReadArgs.Builder.block(100).count(500), XReadArgs.StreamOffset.lastConsumed("krr:race:orders"));
    batch.forEach(m -> workers.execute(() -> process(m)));
    awaitBatch();
    reader.xack("krr:race:orders", "krr-race", ids(batch));   // ACK해야 PEL에서 빠짐
}`,
      },
      {
        id: 'redis-replay',
        title: '재처리 · XRANGE와 보존 윈도우',
        summary: '레이스가 끝나면 최근 1,500건만 남기고 XTRIM합니다. 재처리는 XRANGE로 남은 범위만 읽을 수 있습니다.',
        file: SRC + 'redis/RedisReplay.java',
        code: `// 컨슈머 그룹이 다 따라잡은 뒤에만 잘라야 읽지 않은 항목을 잃지 않음
if (raceLane.finished()) {
    cmd.xtrim("krr:race:orders", 1500);            // 메모리 윈도우: 최근 1,500건
}

// 재처리: 원하는 ID 범위를 500건씩 페이지로 읽기
String cursor = firstId;
while (true) {
    List<StreamMessage<String, String>> page = cmd.xrange("krr:race:orders",
            Range.create(cursor, lastId), Limit.from(500));
    if (page.isEmpty()) break;
    found.addAll(page);
    cursor = nextAfter(page);
}
// 요청 2,000건 중 트리밍된 500건은 이미 메모리에서 사라짐`,
      },
      {
        id: 'redis-spike',
        title: '스파이크 · XADD MAXLEN',
        summary: 'XADD 때마다 MAXLEN 5,000을 지정해 스트림 길이를 묶어 둡니다. 넘친 오래된 항목은 바로 삭제됩니다.',
        file: SRC + 'redis/RedisSpike.java',
        code: `XAddArgs trim = XAddArgs.Builder.maxlen(5000);   // 정확한 트리밍

for (int i = 0; i < count; i++) {
    pub.xadd("krr:spike", trim,
            "run", runId, "seq", Integer.toString(i), "ts", Long.toString(System.nanoTime()));
}

// 메모리에서 바로 읽으므로 지연이 서브 밀리초 수준
// 버스트가 끝나면 스트림에는 최근 5,000건만 남음 (XLEN = 5000)`,
      },
      {
        id: 'redis-dlq',
        title: '장애 격리 · PEL, XPENDING, XCLAIM',
        summary: '실패한 메시지는 XACK하지 않아 PEL에 남습니다. XPENDING으로 찾아 XCLAIM으로 다시 받고, 3회 실패하면 DLQ 스트림으로 옮깁니다.',
        file: SRC + 'redis/RedisPoison.java',
        code: `while (running) {
    // 1) 새 메시지
    r.xreadgroup(me, XReadArgs.Builder.block(20).count(100),
            XReadArgs.StreamOffset.lastConsumed("krr:poison:orders")).forEach(m -> dispatch(m, 0));

    // 2) PEL에 남은 실패 메시지: 백오프가 지나면 XCLAIM으로 재전달
    for (PendingMessage p : r.xpending("krr:poison:orders", "krr-poison",
            Range.create("-", "+"), Limit.from(200))) {
        int retries = (int) p.getRedeliveryCount() - 1;
        if (p.getMsSinceLastDelivery() < backoffMs(retries)) continue;
        r.xclaim("krr:poison:orders", me, backoffMs(retries), p.getId())
         .forEach(m -> dispatch(m, retries + 1));
    }
}

void handle(StreamMessage<String, String> m, int retry) {
    switch (ledger.handle(order, retry)) {
        case SUCCESS -> cmd.xack("krr:poison:orders", "krr-poison", m.getId());
        case RETRY -> { }                                   // XACK 안 함 → PEL에 남음
        case QUARANTINE -> {
            cmd.xadd("krr:poison:dlq", "o", order.encode(), "deliveries", Integer.toString(retry + 1));
            cmd.xack("krr:poison:orders", "krr-poison", m.getId());
        }
    }
}`,
      },
    ],
  },
  {
    broker: 'RABBITMQ',
    client: 'com.rabbitmq:amqp-client',
    intro: '기본 익스체인지로 큐에 발행하고, 수동 ACK 컨슈머가 prefetch 범위 안에서 받아 처리합니다.',
    snippets: [
      {
        id: 'rabbit-basic',
        title: '발행 · 소비 (레이스)',
        summary: 'basicQos로 prefetch를 정하고 수동 ACK로 소비합니다. ACK된 메시지는 큐에서 사라집니다.',
        file: SRC + 'rabbit/RabbitLane.java',
        code: `channel.queueDeclare("krr.race.orders", false, false, false, null);

// 발행: 기본 익스체인지("") + 라우팅 키 = 큐 이름
channel.basicPublish("", "krr.race.orders", null, msg.encode().getBytes(UTF_8));

// 소비: 한 번에 최대 250건까지 미확인 상태로 받음
ch.basicQos(250);
ch.basicConsume("krr.race.orders", false /* autoAck */, "krr-race-consumer", new DefaultConsumer(ch) {
    @Override
    public void handleDelivery(String tag, Envelope env, AMQP.BasicProperties props, byte[] body) {
        workers.execute(() -> {
            process(body);
            ch.basicAck(env.getDeliveryTag(), false);   // ACK 즉시 큐에서 삭제
        });
    }
});`,
      },
      {
        id: 'rabbit-replay',
        title: '재처리 · 지원하지 않음',
        summary: '큐는 전달이 끝난 메시지를 보관하지 않습니다. 남은 건수를 확인해 보면 ACK된 주문은 0건입니다.',
        file: SRC + 'rabbit/RabbitReplay.java',
        code: `long depth = channel.queueDeclarePassive("krr.race.orders").getMessageCount();
GetResponse peek = channel.basicGet("krr.race.orders", false);

stats.availableCount = (peek == null) ? 0 : (int) Math.min(depth, total);
// → 0: ACK된 2,000건은 이미 삭제되어 다시 읽을 수 없음
// 재처리가 필요하면 별도 저장소(DB, 아웃박스)나 RabbitMQ Streams를 써야 함`,
      },
      {
        id: 'rabbit-spike',
        title: '스파이크 · x-max-length',
        summary: '큐 길이 상한(5,000)과 넘칠 때의 정책(drop-head)을 큐 인자로 선언합니다. 스파이크 측정은 autoAck로 소비합니다.',
        file: SRC + 'rabbit/RabbitSpike.java',
        code: `Map<String, Object> args = new HashMap<>();
args.put("x-max-length", 5000);        // 큐 길이 상한
args.put("x-overflow", "drop-head");   // 넘치면 가장 오래된 메시지부터 버림
admin.queueDeclare("krr.spike", false, false, false, args);

consumer.basicQos(1000);
consumer.basicConsume("krr.spike", true /* autoAck */, new DefaultConsumer(consumer) {
    @Override
    public void handleDelivery(String t, Envelope env, AMQP.BasicProperties props, byte[] body) {
        stats.recordConsumed(sentNanos(body), System.nanoTime());
    }
});
// 소비가 끝나면 큐 잔량 0 → 보존되는 데이터 없음`,
      },
      {
        id: 'rabbit-dlq',
        title: '장애 격리 · DLX',
        summary: '큐에 x-dead-letter-exchange를 걸어 두면, basicReject(requeue=false)한 메시지를 브로커가 DLQ로 옮깁니다.',
        file: SRC + 'rabbit/RabbitPoison.java',
        code: `// DLX와 DLQ 선언 후, 메인 큐에 dead-letter 인자 지정
ch.exchangeDeclare("krr.poison.dlx", BuiltinExchangeType.DIRECT, true);
ch.queueDeclare("krr.poison.dlq", true, false, false, null);
ch.queueBind("krr.poison.dlq", "krr.poison.dlx", "krr.poison.dlq");

Map<String, Object> args = new HashMap<>();
args.put("x-dead-letter-exchange", "krr.poison.dlx");
args.put("x-dead-letter-routing-key", "krr.poison.dlq");
ch.queueDeclare("krr.poison.orders", true, false, false, args);

void handle(long tag, AMQP.BasicProperties props, PoisonOrder order) {
    int retry = header(props, "x-retry-count");
    switch (ledger.handle(order, retry)) {
        case SUCCESS -> channel.basicAck(tag, false);
        case RETRY -> {                                       // 백오프 후 재발행, 원본은 ACK
            scheduler.schedule(() -> publish("krr.poison.orders", order, retry + 1),
                    backoffMs(retry), TimeUnit.MILLISECONDS);
            channel.basicAck(tag, false);
        }
        case QUARANTINE -> channel.basicReject(tag, false);  // 브로커가 DLX로 보냄
    }
}`,
      },
    ],
  },
];
