CREATE TABLE notification_event_deliveries (
    event_key VARCHAR(255) PRIMARY KEY,
    status VARCHAR(20) NOT NULL DEFAULT 'processing',
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_notification_event_delivery_status CHECK (status IN ('processing', 'completed'))
);

CREATE INDEX idx_notification_event_deliveries_status_updated
    ON notification_event_deliveries(status, updated_at);
