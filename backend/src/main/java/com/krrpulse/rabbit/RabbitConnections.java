package com.krrpulse.rabbit;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.rabbitmq.client.Connection;
import com.rabbitmq.client.ConnectionFactory;

@Component
public class RabbitConnections {
    private final ConnectionFactory factory = new ConnectionFactory();

    public RabbitConnections(@Value("${krr.rabbitmq.host}") String host,
                             @Value("${krr.rabbitmq.port}") int port,
                             @Value("${krr.rabbitmq.username}") String username,
                             @Value("${krr.rabbitmq.password}") String password) {
        factory.setHost(host);
        factory.setPort(port);
        factory.setUsername(username);
        factory.setPassword(password);
        factory.setConnectionTimeout(5000);
        factory.setAutomaticRecoveryEnabled(true);
    }

    public Connection connect(String name) throws Exception {
        return factory.newConnection(name);
    }
}
