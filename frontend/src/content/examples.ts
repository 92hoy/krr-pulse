/**
 * "이럴 땐 이렇게" — short usage examples per code item. These are generic
 * usage patterns (not from the backend) showing the same API in other situations.
 */
export interface UsageExample {
  situation: string;
  code: string;
}

export const EXAMPLES: Record<string, UsageExample[]> = {
  'kafka-basic': [
    {
      situation: '같은 고객의 주문 순서를 지켜야 할 때 → 고객 ID를 key로 보내 같은 파티션에 모읍니다.',
      code: `producer.send(new ProducerRecord<>("orders", order.customerId(), json));`,
    },
    {
      situation: '메시지를 절대 잃으면 안 될 때 → 모든 복제본 확인과 멱등 프로듀서를 켭니다.',
      code: `pp.put(ProducerConfig.ACKS_CONFIG, "all");
pp.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, true);`,
    },
    {
      situation: '처리량을 늘리고 싶을 때 → 같은 group.id로 컨슈머를 파티션 수만큼 띄웁니다.',
      code: `cp.put(ConsumerConfig.GROUP_ID_CONFIG, "order-service");
consumer.subscribe(List.of("orders"));   // 파티션이 컨슈머들에게 자동 분배`,
    },
  ],
  'kafka-replay': [
    {
      situation: '배포 버그로 어제 오후 데이터를 다시 처리해야 할 때 → 시각으로 오프셋을 찾아 되감습니다.',
      code: `long ts = Instant.parse("2026-12-02T14:00:00Z").toEpochMilli();
Map<TopicPartition, Long> query = tps.stream().collect(toMap(tp -> tp, tp -> ts));
consumer.offsetsForTimes(query).forEach((tp, o) -> consumer.seek(tp, o.offset()));`,
    },
    {
      situation: '새 서비스가 과거 이벤트 전부로 초기 데이터를 채울 때(백필) → 새 그룹으로 처음부터 읽습니다.',
      code: `cp.put(ConsumerConfig.GROUP_ID_CONFIG, "search-indexer");
cp.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");`,
    },
  ],
  'kafka-spike': [
    {
      situation: '트래픽이 몰려 처리량이 더 중요할 때 → 배치를 키우고 압축합니다.',
      code: `pp.put(ProducerConfig.LINGER_MS_CONFIG, 20);
pp.put(ProducerConfig.BATCH_SIZE_CONFIG, 256 * 1024);
pp.put(ProducerConfig.COMPRESSION_TYPE_CONFIG, "lz4");`,
    },
    {
      situation: '디스크가 걱정될 때 → 토픽 보존 기간을 줄입니다 (기본 7일).',
      code: `admin.incrementalAlterConfigs(Map.of(topicResource, List.of(
    new AlterConfigOp(new ConfigEntry("retention.ms", "86400000"), AlterConfigOp.OpType.SET))));`,
    },
  ],
  'kafka-dlq': [
    {
      situation: 'Spring을 쓴다면 → 재시도 토픽과 DLT를 어노테이션 하나로 만듭니다.',
      code: `@RetryableTopic(attempts = "4", backoff = @Backoff(delay = 1000, multiplier = 2))
@KafkaListener(topics = "orders")
void listen(Order order) { process(order); }`,
    },
    {
      situation: 'DLT를 모니터링할 때 → DLT 끝 오프셋이 늘면 알림을 보냅니다.',
      code: `long dltSize = consumer.endOffsets(List.of(dltPartition)).get(dltPartition) - lastChecked;
if (dltSize > 0) alert("orders.DLT에 " + dltSize + "건 쌓임");`,
    },
  ],
  'redis-basic': [
    {
      situation: '이미 Redis를 쓰는 서비스에 가벼운 작업 큐가 필요할 때 → 스트림 하나와 그룹 하나면 충분합니다.',
      code: `redis.xadd("jobs:email", Map.of("to", email, "template", "welcome"));
redis.xreadgroup(Consumer.from("mailers", "worker-1"), XReadArgs.StreamOffset.lastConsumed("jobs:email"));`,
    },
    {
      situation: '워커를 늘려 병렬 처리할 때 → 같은 그룹에 이름만 다른 컨슈머를 추가합니다.',
      code: `Consumer.from("mailers", "worker-2");   // 각 항목은 그룹 안에서 한 워커에게만 전달`,
    },
    {
      situation: '최근 이벤트만 실시간으로 보고 싶을 때(그룹 없이) → $ 이후 새 항목만 기다립니다.',
      code: `redis.xread(XReadArgs.Builder.block(5000), XReadArgs.StreamOffset.latest("events:clicks"));`,
    },
  ],
  'redis-replay': [
    {
      situation: '최근 1시간 이벤트만 다시 보고 싶을 때 → ID에 들어 있는 밀리초 시각으로 범위를 정합니다.',
      code: `long from = System.currentTimeMillis() - 3_600_000;
redis.xrange("events:orders", Range.create(from + "-0", "+"));`,
    },
    {
      situation: '컨슈머 그룹을 처음부터 다시 읽게 할 때 → 그룹 커서를 0으로 되돌립니다.',
      code: `redis.xgroupSetid(XReadArgs.StreamOffset.from("events:orders", "0"), "analytics");`,
    },
  ],
  'redis-spike': [
    {
      situation: '메모리를 아끼면서 성능도 챙길 때 → 근사 트리밍(~)으로 트리밍 비용을 줄입니다.',
      code: `redis.xadd("metrics", XAddArgs.Builder.maxlen(10_000).approximateTrimming(), fields);`,
    },
    {
      situation: '개수가 아니라 기간으로 보존할 때 → MINID로 하루 지난 항목을 지웁니다 (Redis 6.2+).',
      code: `String cutoff = (System.currentTimeMillis() - 86_400_000) + "-0";
redis.xtrim("metrics", XTrimArgs.Builder.minId(cutoff));`,
    },
  ],
  'redis-dlq': [
    {
      situation: '죽은 워커가 들고 있던 메시지를 회수할 때 → 30초 넘게 처리 안 된 항목을 XAUTOCLAIM으로 가져옵니다 (Redis 6.2+).',
      code: `redis.xautoclaim("jobs:email", XAutoClaimArgs.Builder.xautoclaim(
        Consumer.from("mailers", "worker-1"), Duration.ofSeconds(30), "0-0").count(50));`,
    },
    {
      situation: '쌓인 미처리 건수를 확인할 때 → XPENDING 요약으로 컨슈머별 대기 건수를 봅니다.',
      code: `PendingMessages summary = redis.xpending("jobs:email", "mailers");
summary.getCount();               // 전체 미확인 건수
summary.getConsumerMessageCount(); // 컨슈머별 건수`,
    },
  ],
  'rabbit-basic': [
    {
      situation: '브로커가 재시작돼도 메시지를 지켜야 할 때 → durable 큐 + persistent 메시지로 보냅니다.',
      code: `channel.queueDeclare("orders", true /* durable */, false, false, null);
channel.basicPublish("", "orders", MessageProperties.PERSISTENT_TEXT_PLAIN, body);`,
    },
    {
      situation: '이벤트 하나를 여러 서비스에 뿌릴 때 → fanout 익스체인지에 큐를 여러 개 묶습니다.',
      code: `channel.exchangeDeclare("order.events", BuiltinExchangeType.FANOUT, true);
channel.queueBind("mail.orders", "order.events", "");
channel.queueBind("point.orders", "order.events", "");`,
    },
    {
      situation: '종류별로 다른 큐에 보낼 때 → topic 익스체인지의 라우팅 키 패턴을 씁니다.',
      code: `channel.queueBind("refunds", "orders.topic", "order.*.refund");
channel.basicPublish("orders.topic", "order.card.refund", null, body);`,
    },
  ],
  'rabbit-replay': [
    {
      situation: '나중에 다시 읽어야 하는 이벤트라면 → 소비해도 지워지지 않는 Stream 큐로 선언합니다 (RabbitMQ 3.9+).',
      code: `channel.queueDeclare("orders.stream", true, false, false, Map.of("x-queue-type", "stream"));
ch.basicQos(100);
ch.basicConsume("orders.stream", false, Map.of("x-stream-offset", "first"), consumer);`,
    },
    {
      situation: '일반 큐를 유지하면서 재처리가 필요하면 → 처리 전에 DB(아웃박스)에 남겨 두고 거기서 다시 발행합니다.',
      code: `outboxRepository.save(new OutboxEvent(order.id(), payload));   // 같은 트랜잭션
// 재처리 시: outboxRepository.findSince(time).forEach(e -> publish(e));`,
    },
  ],
  'rabbit-spike': [
    {
      situation: '큐가 가득 차면 새 메시지를 거절하고 프로듀서에게 알릴 때 → reject-publish + publisher confirm.',
      code: `args.put("x-max-length", 10_000);
args.put("x-overflow", "reject-publish");
channel.confirmSelect();   // 거절되면 nack 확인을 받음`,
    },
    {
      situation: '오래 기다린 메시지는 의미가 없을 때 → 메시지 TTL로 자동 만료시킵니다.',
      code: `args.put("x-message-ttl", 60_000);   // 60초 지나면 삭제 (DLX가 있으면 그쪽으로)`,
    },
  ],
  'rabbit-dlq': [
    {
      situation: '재시도를 일정 시간 뒤에 하고 싶을 때 → TTL 대기 큐를 거쳐 원래 큐로 돌아오게 합니다.',
      code: `channel.queueDeclare("orders.wait-5s", true, false, false, Map.of(
    "x-message-ttl", 5000,
    "x-dead-letter-exchange", "",
    "x-dead-letter-routing-key", "orders"));   // 5초 뒤 원래 큐로`,
    },
    {
      situation: 'DLQ에 몇 번 실패했는지 보고 싶을 때 → 브로커가 붙여 주는 x-death 헤더를 읽습니다.',
      code: `List<Map<String, Object>> deaths = (List<Map<String, Object>>) props.getHeaders().get("x-death");
long count = (Long) deaths.get(0).get("count");`,
    },
  ],
};
