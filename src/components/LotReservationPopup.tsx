import { useEffect, useState, type ChangeEvent } from 'react';
import { Lot } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  MapPin,
  Ruler,
  X,
  Maximize,
  Home,
  CheckCircle2,
  DollarSign,
  User,
  Mail,
  Phone,
  Loader2,
  CreditCard,
  MessageCircle
} from 'lucide-react';
import { OFFER_PRICE } from '@/services/mockData';
import { getLotSpec, getStageLotSpec, calculateCashPrice, getMinipiePlan, getFinancingPlan, FINANCING_PLAN_IDS, FINANCING_PLAN_LABELS, type FinancingPlanId } from '@/services/lotSpecs';
import { useToast } from '@/hooks/use-toast';
import { RutInput } from '@/components/RutInput';
import { z } from 'zod';
import { validateRutRaw } from '@/lib/rut';
import { REGIONES_Y_COMUNAS } from '@/data/chile-data';
import { trackPixelEvent, hashData, normalizeAndHashPhone, cacheUserData } from '@/lib/metaTracking';



interface LotReservationPopupProps {
  lot: Lot | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  isTemporarilyLocked: boolean;
  sessionId: string;
}

interface ContactFormData {
  name: string;
  email: string;
  phone: string;
  rut: string;
  rutRaw: string;
  marital_status: string;
  profession: string;
  nationality: string;
  address_street: string;
  address_number: string;
  address_commune: string;
  address_region: string;
}

export const LotReservationPopup = ({ lot, isOpen, onClose, onConfirm, isTemporarilyLocked, sessionId }: LotReservationPopupProps) => {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<FinancingPlanId>('minipie');
  const [onlinePeople, setOnlinePeople] = useState<number>(100);
  const [formData, setFormData] = useState<ContactFormData>({
    name: '',
    email: '',
    phone: '',
    rut: '',
    rutRaw: '',
    marital_status: '',
    profession: '',
    nationality: 'Chilena',
    address_street: '',
    address_number: '',
    address_commune: '',
    address_region: '',
  });
  const [errors, setErrors] = useState<Partial<ContactFormData>>({});

  // Fallback calculation in case DB data is missing or loading
  const getTotalInstallments = (area: number | null | undefined, stage?: number | null) => {
    if (area == null || stage === 4) return null;
    if (area >= 200 && area <= 299) return 71;
    if (area >= 300 && area <= 399) return 81;
    return null;
  };

  const getPieAmount = (area: number | null | undefined, stage?: number | null) => {
    if (area == null || stage === 4) return null;
    if (area >= 200 && area <= 299) return 1500000;
    if (area >= 300 && area <= 399) return 3500000;
    return null;
  };

  const getValorCuota = (area: number | null | undefined) => {
    if (area == null) return null;
    if (area >= 200 && area <= 299) return 550000;
    if (area >= 300 && area <= 399) return 550000;
    return null;
  };



  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const validateForm = (): boolean => {
    const newErrors: Partial<ContactFormData> = {};

    if (!formData.name.trim()) {
      newErrors.name = 'El nombre es requerido';
    } else if (formData.name.trim().length < 2) {
      newErrors.name = 'El nombre debe tener al menos 2 caracteres';
    }

    if (!formData.email.trim()) {
      newErrors.email = 'El correo electrónico es requerido';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Ingresa un correo electrónico válido';
    }

    if (!formData.phone.trim()) {
      newErrors.phone = 'El número de teléfono es requerido';
    } else if (!/^[+]?[\d\s-]{8,15}$/.test(formData.phone.replace(/\s/g, ''))) {
      newErrors.phone = 'Ingresa un número de teléfono válido';
    }

    if (!formData.rut.trim()) {
      newErrors.rut = 'El RUT es requerido';
    } else if (validateRutRaw(formData.rut.trim()) !== true) {
      newErrors.rut = 'Ingresa un RUT válido (ej: 19.405.444-7)';
    }

    if (!formData.marital_status) newErrors.marital_status = 'El estado civil es requerido';
    if (!formData.profession.trim()) newErrors.profession = 'La profesión es requerida';
    if (!formData.nationality.trim()) newErrors.nationality = 'La nacionalidad es requerida';
    if (!formData.address_street.trim()) newErrors.address_street = 'La calle es requerida';
    if (!formData.address_number.trim()) newErrors.address_number = 'El número es requerido';
    if (!formData.address_commune.trim()) newErrors.address_commune = 'La comuna es requerida';
    if (!formData.address_region.trim()) newErrors.address_region = 'La región es requerida';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const submitToWebpay = (url: string, token: string) => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = url;
    form.style.display = 'none';

    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'token_ws';
    input.value = token;
    form.appendChild(input);

    document.body.appendChild(form);
    form.submit();
  };

  const handleSubmit = async () => {
    if (!lot) return;
    if (isTemporarilyLocked) {
      toast({
        title: 'Lote temporalmente bloqueado',
        description: 'Este lote está siendo procesado por otra persona. Intenta nuevamente en unos minutos.',
      });
      return;
    }
    if (!validateForm()) return;

    setIsSubmitting(true);

    const contactName = formData.name.trim();
    const contactEmail = formData.email.trim();
    const contactPhone = formData.phone.trim();
    const contactRut = formData.rut.trim();
    const offerPrice = lot.totalPrice || OFFER_PRICE;

    // Fire the InitiateCheckout pixel immediately before reaching out to the backend
    try {
      trackPixelEvent('InitiateCheckout', {
        content_type: 'product',
        content_ids: [lot.id.toString()],
        content_name: `Reserva Lote ${lot.number} Etapa ${lot.stage}`,
        value: 500000,
        currency: 'CLP',
      }, sessionId);
    } catch (err) {
      console.error("Meta tracking failed:", err);
    }

    // Tiny delay to ensure the pixel network request has time to get dispatched 
    // before the main thread starts the API fetch and potential navigation
    await new Promise(resolve => setTimeout(resolve, 300));

    try {
      let utmData = {};
      try {
        const utmDataStr = sessionStorage.getItem('lomas_utm_data');
        if (utmDataStr) {
          utmData = JSON.parse(utmDataStr);
        }
      } catch (e) {
        console.warn("Could not parse UTM data");
      }

      // Record offline identity for future Meta Advanced Matching
      cacheUserData(
        contactName,
        contactEmail,
        contactPhone,
        formData.address_commune,
        formData.address_region
      );

      const res = await fetch('/api/webpay/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          lotId: lot.id,
          sessionId,
          name: contactName,
          email: contactEmail,
          phone: contactPhone,
          rut: contactRut,
          marital_status: formData.marital_status,
          profession: formData.profession,
          nationality: formData.nationality,
          address_street: formData.address_street,
          address_number: formData.address_number,
          address_commune: formData.address_commune,
          address_region: formData.address_region,
          ...(activePlanId ? { plan: activePlanId } : {}),
          ...utmData
        }),
      });

      const jsonUnknown: unknown = await res.json().catch(() => null);
      const parsed = z
        .object({
          ok: z.boolean().optional(),
          token: z.string().min(1).optional(),
          url: z.string().min(1).optional(),
          error: z.string().optional(),
        })
        .passthrough()
        .safeParse(jsonUnknown);

      const json = parsed.success ? parsed.data : null;
      if (!res.ok || !json?.ok || !json?.token || !json?.url) {
        const msg = typeof json?.error === 'string' ? json.error : 'No se pudo iniciar el pago. Intenta nuevamente.';
        throw new Error(msg);
      }

      toast({
        title: 'Datos registrados',
        description: 'Redirigiendo al pago...',
      });

      onConfirm();
      handleClose();
      submitToWebpay(json.url, json.token);
    } catch (error) {
      console.error('Error starting payment:', error);
      toast({
        title: 'No se pudo iniciar el pago',
        description: error instanceof Error ? error.message : 'Intenta nuevamente.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setFormData({
      name: '', email: '', phone: '', rut: '', rutRaw: '',
      marital_status: '', profession: '', nationality: 'Chilena',
      address_street: '', address_number: '', address_commune: '', address_region: ''
    });
    setErrors({});
    onClose();
  };

  useEffect(() => {
    if (isOpen) {
      window.dispatchEvent(new CustomEvent('toggle-sticky-bar', { detail: { show: false } }));
    } else {
      window.dispatchEvent(new CustomEvent('toggle-sticky-bar', { detail: { show: true } }));
    }

    // Cleanup: ensure it's shown if component unmounts while open (safeguard)
    return () => {
      if (isOpen) {
        window.dispatchEvent(new CustomEvent('toggle-sticky-bar', { detail: { show: true } }));
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const randomInt = (min: number, max: number) =>
      Math.floor(Math.random() * (max - min + 1)) + min;

    setOnlinePeople(randomInt(20, 111));

    const interval = window.setInterval(() => {
      setOnlinePeople(randomInt(20, 111));
    }, randomInt(2500, 5500));

    return () => {
      window.clearInterval(interval);
    };
  }, [isOpen]);

  if (!isOpen || !lot) return null;

  const isExplicitDisplayLabel =
    lot.displayLabel != null && String(lot.displayLabel).trim().length > 0 && lot.displayLabel !== lot.number;
  const fallbackStageLotNumber =
    lot.stageLotNumber != null
      ? String(lot.stageLotNumber)
      : (getLotSpec(lot.id)?.stageLotNumber != null ? String(getLotSpec(lot.id)!.stageLotNumber) : lot.number);
  const lotDisplay = isExplicitDisplayLabel ? String(lot.displayLabel) : fallbackStageLotNumber;
  const lotStageLabel = lot.displayStage ?? lot.stage;
  const lotLabel = `L-${lotDisplay}`;
  const parsedDisplay = Number.parseInt(String(lotDisplay), 10);
  const stageLotNumber = Number.isFinite(parsedDisplay) ? parsedDisplay : null;
  const lotSpec =
    lotStageLabel && stageLotNumber != null
      ? getStageLotSpec(lotStageLabel, stageLotNumber)
      : getLotSpec(lot.id);
  const dimensions = lotSpec?.dimensions;
  const lotArea = lotSpec?.area_m2 || lot.area;
  // Use cuotas from lot data (DB) first, fallback to calculation if missing
  const lotInstallments = lot.cuotas ?? getTotalInstallments(lotArea, lotStageLabel);
  // Use pie from lot data (DB) first, fallback to calculation if missing
  const lotPie = lot.pie ?? getPieAmount(lotArea, lotStageLabel);
  const offerPrice = OFFER_PRICE;
  // El precio contado no vive en la base: se deriva del area en el front.
  const cashPrice = calculateCashPrice(lotArea ?? null);
  // El cliente puede elegir minipie o pie normal solo si el lote esta con los
  // precios oficiales del minipie (mismo pie y cuotas). Un lote con precio
  // especial muestra lo que tiene la base y no ofrece planes.
  const candidatePlan = lotStageLabel !== 4 ? getMinipiePlan(lotArea ?? null) : null;
  const canChoosePlan =
    candidatePlan != null && lotPie === candidatePlan.pie && lotInstallments === candidatePlan.cuotas;
  const activePlan = canChoosePlan ? getFinancingPlan(selectedPlanId, lotArea ?? null) : null;
  const activePlanId: FinancingPlanId | null = activePlan ? selectedPlanId : null;
  const totalInstallments = activePlan ? activePlan.cuotas : lotInstallments;
  const pieAmount = activePlan ? activePlan.pie : lotPie;
  // Use valorCuota from lot data (DB) first, fallback to calculation if missing
  const valorCuotaAmount = activePlan ? activePlan.steps[0].amount : (lot.valorCuota ?? getValorCuota(lotArea));
  const lastInstallmentAmount = activePlan
    ? activePlan.steps[activePlan.steps.length - 1].amount
    : lot.last_installment_amount ?? (lotArea != null && lotStageLabel !== 4 ? (lotArea < 300 ? 890000 : 590000) : null);
  const totalPriceAmount = activePlan ? activePlan.totalCredito : lot.totalPrice;
  const showOfferSection = totalInstallments != null;
  const whatsappHref = `https://wa.me/56973077128?text=${encodeURIComponent(
    `Promoción Lomas del Mar - ${lotStageLabel != null ? `Etapa ${lotStageLabel} - ` : ''}Quiero comprar mi terreno en Lomas del Mar, quiero consultar por el lote "${lotLabel}".`
  )}`;

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={handleClose}
      />

      {/* Popup Content - Wider on tablets/desktops */}
      <div className="relative bg-card rounded-2xl shadow-2xl w-full max-w-lg md:max-w-3xl lg:max-w-4xl animate-scale-in border border-border max-h-[90vh] overflow-hidden flex flex-col">
        {/* Close Button */}
        <button
          onClick={handleClose}
          className="absolute top-4 right-4 z-10 p-2 rounded-full bg-muted/80 text-muted-foreground hover:text-foreground hover:bg-muted transition-all duration-200 hover:scale-110"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Scrollable Content - Only mobile needs scroll */}
        <div className="overflow-y-auto flex-1 p-6 md:p-8">
          <div className="mb-4">
            <div className="relative w-full overflow-hidden rounded-xl bg-red-600 text-white px-4 py-2 text-sm font-semibold shadow-sm animate-urgent-pulse">
              <div className="pointer-events-none absolute inset-0 -skew-x-12 opacity-0.35 bg-gradient-to-r from-transparent via-white to-transparent animate-shine" />
              Apurate, que tenemos {onlinePeople} personas en linea.
            </div>
          </div>
          {/* Header */}
          <div className="text-center mb-6">
            <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4 transition-all duration-300 hover:scale-110 hover:bg-primary/20 hover:shadow-lg">
              <MapPin className="w-10 h-10 text-primary" />
            </div>

            {isTemporarilyLocked && (
              <div className="mb-4 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 text-sm">
                Este lote está temporalmente bloqueado por otra persona mientras procesa el pago.
                Puedes ver la información, pero no puedes continuar al pago por ahora.
              </div>
            )}
            <h2 className="text-3xl font-bold text-foreground">Lote {lotLabel}</h2>
            <p className="text-muted-foreground mt-1">Disponible para reserva</p>
            {lotStageLabel != null && (
              <span className="inline-block mt-3 px-4 py-1.5 bg-primary/10 text-primary text-sm font-medium rounded-full transition-all duration-200 hover:bg-primary/20 hover:scale-105">
                Etapa {lotStageLabel}
              </span>
            )}
            {activePlanId === 'minipie' && (
              <div className="mt-3">
                <span className="inline-block px-4 py-1.5 bg-amber-400/20 text-amber-700 text-sm font-bold rounded-full border border-amber-400/40 animate-pulse">
                  🎉 Promoción Minipie
                </span>
              </div>
            )}
          </div>

          {/* Security & Payment Badges (Top Position) */}
          <div className="bg-muted/30 rounded-xl p-4 mb-6 border border-border/50 text-center animate-in fade-in slide-in-from-top-4 duration-500 delay-200">
            <div className="flex items-center justify-center gap-2 mb-3 text-alimin-green font-bold text-sm uppercase tracking-wide">
              <div className="w-2 h-2 rounded-full bg-alimin-green animate-pulse" />
              Pagos 100% Seguros
            </div>
            <div className="flex justify-center items-center gap-4">
              <img src="/Mastercard-logo.svg" alt="Mastercard" className="h-8 w-auto object-contain" />
              <img src="/Diseño sin título (2).svg" alt="Visa" className="h-8 w-auto object-contain" />
              <img src="/Diseño sin título (1).svg" alt="Payment" className="h-8 w-auto object-contain" />
              <img src="/Diseño sin título (3).svg" alt="Redcompra" className="h-8 w-auto object-contain" />
            </div>
            <p className="text-xs text-muted-foreground mt-3">
              Tus datos están protegidos con encriptación SSL de 256-bits.
            </p>
          </div>

          {/* Info Cards Grid */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
            {/* Área */}
            <div className="group p-4 bg-muted/50 rounded-xl border border-transparent transition-all duration-200 hover:scale-105 hover:bg-primary/10 hover:border-primary/30 hover:shadow-md cursor-default">
              <div className="flex items-center gap-2 mb-1">
                <Ruler className="w-4 h-4 text-primary transition-transform duration-200 group-hover:scale-110" />
                <span className="text-xs text-muted-foreground">Área Total</span>
              </div>
              <span className="text-lg font-bold text-foreground">{lotArea} m²</span>
            </div>

            {/* Lote */}
            <div className="group p-4 bg-muted/50 rounded-xl border border-transparent transition-all duration-200 hover:scale-105 hover:bg-primary/10 hover:border-primary/30 hover:shadow-md cursor-default">
              <div className="flex items-center gap-2 mb-1">
                <MapPin className="w-4 h-4 text-primary transition-transform duration-200 group-hover:scale-110" />
                <span className="text-xs text-muted-foreground">Lote</span>
              </div>
              <span className="text-lg font-bold text-foreground">{lotLabel}</span>
            </div>

            {/* Cuotas */}
            {totalInstallments != null && (
              <div className="group p-4 bg-muted/50 rounded-xl border border-transparent transition-all duration-200 hover:scale-105 hover:bg-primary/10 hover:border-primary/30 hover:shadow-md cursor-default">
                <div className="flex items-center gap-2 mb-1">
                  <DollarSign className="w-4 h-4 text-primary transition-transform duration-200 group-hover:scale-110" />
                  <span className="text-xs text-muted-foreground">Cuotas</span>
                </div>
                <span className="text-lg font-bold text-foreground">{totalInstallments}</span>
              </div>
            )}
          </div>

          {/* Dimensions Section */}
          {dimensions && (dimensions.front_m || dimensions.depth_m) && (
            <div className="group mb-4 p-4 bg-muted/30 rounded-xl border border-transparent transition-all duration-200 hover:bg-muted/50 hover:border-border">
              <p className="text-sm font-medium text-foreground mb-3 flex items-center gap-2">
                <Maximize className="w-4 h-4 text-primary" />
                Dimensiones del terreno
              </p>
              <div className="grid grid-cols-2 gap-3">
                {dimensions.front_m && (
                  <div className="p-3 bg-background/50 rounded-lg transition-all duration-200 hover:bg-primary/10 hover:scale-102">
                    <span className="text-xs text-muted-foreground block">Frente</span>
                    <span className="font-semibold text-foreground">{dimensions.front_m} m</span>
                  </div>
                )}
                {dimensions.depth_m && (
                  <div className="p-3 bg-background/50 rounded-lg transition-all duration-200 hover:bg-primary/10 hover:scale-102">
                    <span className="text-xs text-muted-foreground block">Fondo</span>
                    <span className="font-semibold text-foreground">{dimensions.depth_m} m</span>
                  </div>
                )}
                {dimensions.width_m && dimensions.width_m !== dimensions.front_m && (
                  <div className="p-3 bg-background/50 rounded-lg transition-all duration-200 hover:bg-primary/10 hover:scale-102">
                    <span className="text-xs text-muted-foreground block">Ancho</span>
                    <span className="font-semibold text-foreground">{dimensions.width_m} m</span>
                  </div>
                )}
                {dimensions.other_side_m && (
                  <div className="p-3 bg-background/50 rounded-lg transition-all duration-200 hover:bg-primary/10 hover:scale-102">
                    <span className="text-xs text-muted-foreground block">Otro lado</span>
                    <span className="font-semibold text-foreground">{dimensions.other_side_m} m</span>
                  </div>
                )}
              </div>
              {dimensions.notes && (
                <p className="text-xs text-muted-foreground italic mt-3 pt-3 border-t border-border/50">{dimensions.notes}</p>
              )}
            </div>
          )}

          {/* Price Section */}
          <div className="mb-4 space-y-2">
            {canChoosePlan && (
              <div role="radiogroup" aria-label="Plan de pago" className="grid grid-cols-2 gap-2">
                {FINANCING_PLAN_IDS.map((planId) => {
                  const option = getFinancingPlan(planId, lotArea ?? null);
                  if (!option) return null;
                  const selected = planId === selectedPlanId;
                  return (
                    <button
                      key={planId}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedPlanId(planId)}
                      className={`rounded-xl border-2 px-3 py-3 text-left transition-colors ${
                        selected
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-background hover:border-primary/40'
                      }`}
                    >
                      <span className="block text-xs font-bold uppercase tracking-wide text-primary">
                        {FINANCING_PLAN_LABELS[planId]}
                      </span>
                      <span className="block text-sm md:text-base font-bold text-foreground mt-1">
                        Pie {formatCurrency(option.pie)}
                      </span>
                      <span className="block text-xs md:text-sm text-muted-foreground">
                        {option.cuotas} cuotas desde {formatCurrency(option.steps[0].amount)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="bg-muted/50 rounded-xl p-4 transition-all duration-200 hover:bg-muted/70 hover:scale-[1.02]">
              {pieAmount && (
                <div className="flex justify-between items-center text-sm md:text-base text-gray-600">
                  <span className="font-medium">Pie</span>
                  <span className="font-bold text-gray-900">{formatCurrency(pieAmount)}</span>
                </div>
              )}

              <div className="flex justify-between items-center text-sm md:text-base text-gray-600 mt-1">
                <span className="font-medium">Valor Total</span>
                <span className="text-lg font-bold text-foreground">
                  {totalPriceAmount ? formatCurrency(totalPriceAmount) : 'Consultar'}
                </span>
              </div>

              <div className="flex justify-between items-center text-sm md:text-base text-gray-600 mt-1">
                <span className="font-medium">Financiamiento</span>
                <span className="font-bold text-gray-900">{totalInstallments ?? '---'} cuotas</span>
              </div>

              <div className="flex justify-between items-center text-sm md:text-base text-gray-600 mt-1">
                <span className="font-medium">{activePlan ? 'Cuota año 1' : 'Cuota mensual'}</span>
                <span className="font-bold text-gray-900">
                  {valorCuotaAmount ? formatCurrency(valorCuotaAmount) : '---'}
                </span>
              </div>

              {lastInstallmentAmount && (
                <div className="flex justify-between items-center text-xs md:text-sm text-muted-foreground mt-1 italic">
                  <span>Última cuota estimada</span>
                  <span>{formatCurrency(lastInstallmentAmount)}</span>
                </div>
              )}
            </div>

            {activePlan && (
              <details className="rounded-xl border border-border bg-muted/30 px-4 py-3">
                <summary className="cursor-pointer text-sm md:text-base font-medium text-foreground">
                  Ver cuota a cuota
                </summary>
                <table className="mt-3 w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-muted-foreground">
                      <th className="py-1 font-medium">Año</th>
                      <th className="py-1 font-medium">Cuotas</th>
                      <th className="py-1 font-medium text-right">Cuota mensual</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activePlan.steps.map((step) => (
                      <tr key={step.label} className="border-t border-border/50">
                        <td className="py-1">{step.label}</td>
                        <td className="py-1">{step.from === step.to ? step.from : `${step.from} a ${step.to}`}</td>
                        <td className="py-1 text-right font-semibold">{formatCurrency(step.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-muted-foreground">
                  La cuota se ajusta una vez al año según esta tabla, que forma parte de tu contrato. Total a crédito: {formatCurrency(activePlan.totalCredito)}.
                </p>
              </details>
            )}

            {cashPrice != null && (
              <div className="flex justify-between items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3">
                <span className="text-sm md:text-base font-medium text-foreground">Alternativa al contado</span>
                <span className="text-lg font-bold text-primary">{formatCurrency(cashPrice)}</span>
              </div>
            )}

            {showOfferSection && (
              <>
                <div className="bg-primary/10 p-6 rounded-2xl border border-primary/20">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-primary/20 rounded-lg">
                        <DollarSign className="w-5 h-5 text-primary transition-transform duration-200 group-hover:scale-110" />
                      </div>
                      <span className="font-medium text-foreground">Reserva</span>
                    </div>
                    <span className="text-2xl font-bold text-primary">{formatCurrency(offerPrice)}</span>
                  </div>
                </div>

                <div className="flex justify-center">
                  <a href={whatsappHref} target="_blank" rel="noreferrer" className="inline-block">
                    <Button
                      type="button"
                      className="bg-[#25D366] hover:bg-[#1EBE5D] text-white h-auto px-6 py-2 text-sm rounded-full"
                    >
                      <span className="flex items-center justify-center gap-3 leading-none">
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 448 512"
                          width="22"
                          height="22"
                          fill="currentColor"
                          className="block shrink-0"
                        >
                          <path d="M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 222-99.6 222-222 0-59.3-25.2-115-65.1-157zm-157 341.6c-33.2 0-65.7-8.9-94.2-25.7l-6.7-4-69.8 18.3 18.6-68.1-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.2 130.5 0 101.7-82.8 184.5-184.5 184.5zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 13.2 5.7 23.5 9.1 31.5 11.6 13.2 4.2 25.2 3.6 34.7 2.2 10.6-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.4-5-3.8-10.5-6.6z" />
                        </svg>
                        Consultar por WhatsApp
                      </span>
                    </Button>
                  </a>
                </div>
              </>
            )}
          </div>
          {/* Features */}
          <div className="mb-6 space-y-2">
            {[
              { icon: CheckCircle2, text: 'Financiamiento con Crédito Directo - Proyecto en construcción (Proyecto en verde)' },
              { icon: CheckCircle2, text: 'Servicios básicos incluidos (Luz y agua)' },
              { icon: CheckCircle2, text: 'Rol individual' },
              { icon: Home, text: 'Terreno urbanizado a 8 min de la playa en auto' },
            ].map((feature, index) => (
              <div
                key={index}
                className="group flex items-center gap-3 p-2 rounded-lg transition-all duration-200 hover:bg-muted/50 hover:translate-x-1"
              >
                <feature.icon className="w-4 h-4 text-primary flex-shrink-0 transition-transform duration-200 group-hover:scale-110" />
                <span className="text-sm text-muted-foreground group-hover:text-foreground transition-colors duration-200">{feature.text}</span>
              </div>
            ))}
          </div>

          {/* Separator */}
          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-border"></div>
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="bg-card px-4 py-1 text-foreground font-semibold">Con este pago estás reservando tu terreno y pagando parte del pie</span>
            </div>
          </div>


          {/* Contact Form - 2 columns on larger devices */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
            <div className="group space-y-2">
              <Label htmlFor="name" className="flex items-center gap-2 text-sm">
                <User className="w-4 h-4 text-primary" />
                Nombre Completo
              </Label>
              <Input
                id="name"
                placeholder="Ingresa tu nombre completo"
                value={formData.name}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setFormData({ ...formData, name: e.target.value });
                  if (errors.name) setErrors({ ...errors, name: undefined });
                }}
                className={`transition-all duration-200 focus:scale-[1.01] ${errors.name ? 'border-destructive' : ''}`}
                maxLength={100}
              />
              {errors.name && (
                <p className="text-sm text-destructive animate-fade-in">{errors.name}</p>
              )}
            </div>

            <div className="group space-y-2">
              <Label htmlFor="email" className="flex items-center gap-2 text-sm">
                <Mail className="w-4 h-4 text-primary" />
                Correo Electrónico
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="tu@email.com"
                value={formData.email}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setFormData({ ...formData, email: e.target.value });
                  if (errors.email) setErrors({ ...errors, email: undefined });
                }}
                className={`transition-all duration-200 focus:scale-[1.01] ${errors.email ? 'border-destructive' : ''}`}
                maxLength={255}
              />
              {errors.email && (
                <p className="text-sm text-destructive animate-fade-in">{errors.email}</p>
              )}
            </div>

            <div className="group space-y-2">
              <Label htmlFor="phone" className="flex items-center gap-2 text-sm">
                <Phone className="w-4 h-4 text-primary" />
                Número de Teléfono
              </Label>
              <Input
                id="phone"
                type="tel"
                placeholder="+56 9 1234 5678"
                value={formData.phone}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setFormData({ ...formData, phone: e.target.value });
                  if (errors.phone) setErrors({ ...errors, phone: undefined });
                }}
                className={`transition-all duration-200 focus:scale-[1.01] ${errors.phone ? 'border-destructive' : ''}`}
                maxLength={20}
              />
              {errors.phone && (
                <p className="text-sm text-destructive animate-fade-in">{errors.phone}</p>
              )}
            </div>

            <div className="group space-y-2">
              <Label htmlFor="rut" className="flex items-center gap-2 text-sm">
                <User className="w-4 h-4 text-primary" />
                RUT
              </Label>
              <RutInput
                id="rut"
                value={formData.rut}
                onChange={({ rutFormatted, rutRaw }) => {
                  setFormData({ ...formData, rut: rutFormatted, rutRaw });
                  if (errors.rut) setErrors({ ...errors, rut: undefined });
                }}
                disabled={isTemporarilyLocked}
                className="transition-all duration-200 focus:scale-[1.01]"
              />
              {errors.rut && <p className="text-sm text-destructive animate-fade-in">{errors.rut}</p>}
            </div>

            {/* Nuevos Campos Legales */}
            <div className="group space-y-2">
              <Label htmlFor="marital_status" className="flex items-center gap-2 text-sm">
                Estado Civil
              </Label>
              <select
                id="marital_status"
                value={formData.marital_status}
                onChange={(e) => {
                  setFormData({ ...formData, marital_status: e.target.value });
                  if (errors.marital_status) setErrors({ ...errors, marital_status: undefined });
                }}
                className={`flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 transition-all duration-200 focus:scale-[1.01] ${errors.marital_status ? 'border-destructive' : ''}`}
              >
                <option value="" disabled>Selecciona una opción</option>
                <option value="Soltero/a">Soltero/a</option>
                <option value="Casado/a">Casado/a</option>
                <option value="Viudo/a">Viudo/a</option>
                <option value="Divorciado/a">Divorciado/a</option>
              </select>
              {errors.marital_status && <p className="text-sm text-destructive animate-fade-in">{errors.marital_status}</p>}
            </div>

            <div className="group space-y-2">
              <Label htmlFor="profession" className="flex items-center gap-2 text-sm">Profesión u Oficio</Label>
              <Input
                id="profession"
                placeholder="Ej: Ingeniero, Comerciante"
                value={formData.profession}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setFormData({ ...formData, profession: e.target.value });
                  if (errors.profession) setErrors({ ...errors, profession: undefined });
                }}
                className={`transition-all duration-200 focus:scale-[1.01] ${errors.profession ? 'border-destructive' : ''}`}
              />
              {errors.profession && <p className="text-sm text-destructive animate-fade-in">{errors.profession}</p>}
            </div>

            <div className="group space-y-2">
              <Label htmlFor="nationality" className="flex items-center gap-2 text-sm">Nacionalidad</Label>
              <Input
                id="nationality"
                value={formData.nationality}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setFormData({ ...formData, nationality: e.target.value });
                  if (errors.nationality) setErrors({ ...errors, nationality: undefined });
                }}
                className={`transition-all duration-200 focus:scale-[1.01] ${errors.nationality ? 'border-destructive' : ''}`}
              />
              {errors.nationality && <p className="text-sm text-destructive animate-fade-in">{errors.nationality}</p>}
            </div>

            <div className="col-span-1 md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="group space-y-2">
                <Label htmlFor="address_street" className="flex items-center gap-2 text-sm">Calle / Pasaje</Label>
                <Input
                  id="address_street"
                  placeholder="Av. Principal"
                  value={formData.address_street}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    setFormData({ ...formData, address_street: e.target.value });
                    if (errors.address_street) setErrors({ ...errors, address_street: undefined });
                  }}
                  className={`transition-all duration-200 focus:scale-[1.01] ${errors.address_street ? 'border-destructive' : ''}`}
                />
                {errors.address_street && <p className="text-sm text-destructive animate-fade-in">{errors.address_street}</p>}
              </div>

              <div className="group space-y-2">
                <Label htmlFor="address_number" className="flex items-center gap-2 text-sm">Número</Label>
                <Input
                  id="address_number"
                  placeholder="1234"
                  value={formData.address_number}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    setFormData({ ...formData, address_number: e.target.value });
                    if (errors.address_number) setErrors({ ...errors, address_number: undefined });
                  }}
                  className={`transition-all duration-200 focus:scale-[1.01] ${errors.address_number ? 'border-destructive' : ''}`}
                />
                {errors.address_number && <p className="text-sm text-destructive animate-fade-in">{errors.address_number}</p>}
              </div>
            </div>

            <div className="col-span-1 md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="group space-y-2">
                <Label htmlFor="address_region" className="flex items-center gap-2 text-sm">Región</Label>
                <select
                  id="address_region"
                  value={formData.address_region}
                  onChange={(e) => {
                    setFormData({ ...formData, address_region: e.target.value, address_commune: '' });
                    if (errors.address_region) setErrors({ ...errors, address_region: undefined });
                  }}
                  className={`flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 transition-all duration-200 focus:scale-[1.01] ${errors.address_region ? 'border-destructive' : ''}`}
                >
                  <option value="" disabled>Selecciona una región</option>
                  {REGIONES_Y_COMUNAS.map((region) => (
                    <option key={region.name} value={region.name}>
                      {region.name}
                    </option>
                  ))}
                </select>
                {errors.address_region && <p className="text-sm text-destructive animate-fade-in">{errors.address_region}</p>}
              </div>

              <div className="group space-y-2">
                <Label htmlFor="address_commune" className="flex items-center gap-2 text-sm">Comuna</Label>
                <select
                  id="address_commune"
                  value={formData.address_commune}
                  onChange={(e) => {
                    setFormData({ ...formData, address_commune: e.target.value });
                    if (errors.address_commune) setErrors({ ...errors, address_commune: undefined });
                  }}
                  disabled={!formData.address_region}
                  className={`flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 transition-all duration-200 focus:scale-[1.01] ${errors.address_commune ? 'border-destructive' : ''}`}
                >
                  <option value="" disabled>Selecciona una comuna</option>
                  {formData.address_region &&
                    REGIONES_Y_COMUNAS.find((r) => r.name === formData.address_region)?.communes.map((commune) => (
                      <option key={commune} value={commune}>
                        {commune}
                      </option>
                    ))}
                </select>
                {errors.address_commune && <p className="text-sm text-destructive animate-fade-in">{errors.address_commune}</p>}
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Footer with Buttons */}
        <div className="p-4 border-t border-border bg-card/95 backdrop-blur-sm">


          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={handleClose}
              className="flex-1 transition-all duration-200 hover:scale-[1.02]"
            >
              Cancelar
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={isSubmitting || isTemporarilyLocked}
              className="flex-1 gap-2 transition-all duration-200 hover:scale-[1.02] hover:shadow-lg"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Procesando...
                </>
              ) : (
                <>
                  <CreditCard className="w-4 h-4" />
                  Reservar y Pagar
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div >
  );
};
