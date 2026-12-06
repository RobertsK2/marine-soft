function PaymentMethodToggle({ name, label, description, enabled, onChange }: { name: string; label: string; description: string; enabled: boolean; onChange: (enabled: boolean) => void }) {
  return <label className="payment-method-row">
    <span className="payment-method-copy">
      <span id={`${name}-label`} className="payment-method-label">{label}</span>
      <span id={`${name}-help`} className="payment-method-description">{description}</span>
    </span>
    <input aria-labelledby={`${name}-label`} aria-describedby={`${name}-help`} checked={enabled} onChange={event => onChange(event.target.checked)} role="switch" type="checkbox" name={name} />
  </label>;
}

export function PaymentMethods({ online, atMarina, setOnline, setAtMarina }: {
  online: boolean; atMarina: boolean; setOnline: (value: boolean) => void; setAtMarina: (value: boolean) => void;
}) {
  return <section className="form-section payment-methods-settings" id="payment-methods">
    <h2>Accepted payment methods</h2>
      <p className="payment-methods-help">Enable at least one method. Existing bookings keep their original payment arrangements.</p>
      <div className="payment-methods-list">
        <PaymentMethodToggle name="onlinePayment" label="Pay Online" description="Allow guests to pay online when booking." enabled={online} onChange={setOnline} />
        <PaymentMethodToggle name="payAtMarina" label="Allow Pay at Marina" description="Allow guests to book online and pay directly at the marina." enabled={atMarina} onChange={setAtMarina} />
      </div>
  </section>;
}
