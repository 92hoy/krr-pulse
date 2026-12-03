package com.krrpulse.race;

public enum Broker {
    KAFKA("Kafka", "LAG"),
    REDIS_STREAMS("Redis Streams", "PENDING"),
    RABBITMQ("RabbitMQ", "QUEUE");

    private final String label;
    private final String backlogLabel;

    Broker(String label, String backlogLabel) {
        this.label = label;
        this.backlogLabel = backlogLabel;
    }

    public String label() { return label; }
    public String backlogLabel() { return backlogLabel; }
}
