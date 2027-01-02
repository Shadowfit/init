package com.shadowfit.service.exercise;

import com.shadowfit.global.observability.SessionMetrics;
import com.shadowfit.grpc.AnalyzeRequest;
import com.shadowfit.grpc.AnalyzeResponse;
import com.shadowfit.grpc.ExerciseServiceGrpc;
import com.shadowfit.repository.exercise.ExerciseReferenceReader;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import io.grpc.*;
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder;
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder;
import io.grpc.stub.StreamObserver;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.time.Clock;
import java.util.List;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** #1548 재현 — 시작 호출이 «콜백» 이 아니라 «예외» 로 실패할 때 앱이 무엇을 하는가, 그 예외가 진짜 채널에서 나는가. */
class StartCallLostReproTest {

    /** 지금 동작을 그대로 적는다: 세션을 실패로 바꾸지도, 지표·서킷에 남기지도 않는다. */
    @Test
    void syncExceptionIsSwallowed() {
        ClientInterceptor boom = new ClientInterceptor() {
            public <Q, R> ClientCall<Q, R> interceptCall(MethodDescriptor<Q, R> m, CallOptions o, Channel c) {
                return new ForwardingClientCall.SimpleForwardingClientCall<>(c.newCall(m, o)) {
                    public void start(Listener<R> l, Metadata h) { throw new IllegalStateException("Resolution is pending"); }
                };
            }
        };
        ManagedChannel ch = NettyChannelBuilder.forAddress("127.0.0.1", 1).usePlaintext().build();
        CircuitBreaker cb = CircuitBreaker.of("t", CircuitBreakerConfig.custom().permittedNumberOfCallsInHalfOpenState(1).build());
        cb.transitionToOpenState();
        cb.transitionToHalfOpenState();
        ExerciseReferenceReader reader = mock(ExerciseReferenceReader.class);
        when(reader.read(any())).thenReturn(List.of());
        SessionService sessions = mock(SessionService.class);
        SessionMetrics metrics = mock(SessionMetrics.class);
        AiWorkers workers = mock(AiWorkers.class);
        when(workers.circuitBreaker(anyLong())).thenReturn(cb);
        when(workers.asyncStub(anyLong())).thenReturn(ExerciseServiceGrpc.newStub(ch).withInterceptors(boom));
        var sender = new AnalysisRequestSender(reader, sessions, metrics, workers, Clock.systemUTC());
        var cmd = new AnalysisStartCommand(1L, 1L, "x", "p", "n", "FULL", new SessionTargets("squat", 5, 2, 80, 60), null);

        assertThatThrownBy(() -> sender.send(cmd)).hasMessage("Resolution is pending");
        verifyNoInteractions(sessions);
        verifyNoInteractions(metrics);
        System.out.println("REPRO-A 반쯤 열린 서킷의 다음 호출 허가: " + cb.tryAcquirePermission());
        ch.shutdownNow();
    }

    /** 진짜 채널·서버: 대기 상태로 들어가는 순간에 맞춰 부른다(대기 1초로 줄임, 운영 기본 30분). */
    @Test
    void idleRaceOnRealChannel() throws Exception {
        idleRace(false);
    }

    /** 같은 두드림을 고친 인터셉터를 거쳐 한다 — 안쪽에서는 예외가 나지만 밖으로는 나오지 않고 호출이 AI 에 닿는다. */
    @Test
    void idleRaceWithFix() throws Exception {
        idleRace(true);
    }

    private void idleRace(boolean fixed) throws Exception {
        Server server = NettyServerBuilder.forAddress(new InetSocketAddress("127.0.0.1", 0))
                .addService(new ExerciseServiceGrpc.ExerciseServiceImplBase() {
                    public void startAnalysis(AnalyzeRequest q, StreamObserver<AnalyzeResponse> o) {
                        o.onNext(AnalyzeResponse.newBuilder().setSuccess(true).build());
                        o.onCompleted();
                    }
                }).build().start();
        int n = 60, threads = 3;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        ConcurrentMap<String, AtomicInteger> seen = new ConcurrentHashMap<>();
        ManagedChannel[] ch = new ManagedChannel[n];
        for (int i = 0; i < n; i++) ch[i] = NettyChannelBuilder.forAddress("127.0.0.1", server.getPort()).usePlaintext().idleTimeout(1, TimeUnit.SECONDS).build();
        // 안쪽에서 난 예외를 센다(고친 쪽에서도 그 순간을 실제로 맞혔는지 보려고)
        ClientInterceptor count = new ClientInterceptor() {
            public <Q, R> ClientCall<Q, R> interceptCall(MethodDescriptor<Q, R> m, CallOptions o, Channel c) {
                return new ForwardingClientCall.SimpleForwardingClientCall<>(c.newCall(m, o)) {
                    public void start(Listener<R> l, Metadata h) {
                        try { super.start(l, h); } catch (IllegalStateException e) {
                            seen.computeIfAbsent("안쪽 예외", k -> new AtomicInteger()).incrementAndGet();
                            throw e;
                        }
                    }
                };
            }
        };
        Channel[] use = new Channel[n];
        for (int i = 0; i < n; i++) use[i] = fixed
                ? ClientInterceptors.intercept(ch[i], count, new StartFailureClientInterceptor()) : ClientInterceptors.intercept(ch[i], count);
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(40);
        int rounds = 0;
        while (System.nanoTime() < end) {
            long[] last = new long[n];
            for (int i = 0; i < n; i++) {
                ExerciseServiceGrpc.newBlockingStub(ch[i]).startAnalysis(AnalyzeRequest.getDefaultInstance());
                last[i] = System.nanoTime();
            }
            List<Future<?>> fs = new java.util.ArrayList<>();
            for (int t = 0; t < threads; t++) {
                final int from = t;
                fs.add(pool.submit(() -> {
                    for (int i = from; i < n; i += threads) {
                        // 끝난 뒤 1초에 대기로 들어간다. 그 앞뒤를 newCall 로 촘촘히 두드린다(시작하지 않으면 대기 타이머를 건드리지 않는다).
                        long at = last[i] + 999_000_000L, stop = last[i] + 1_012_000_000L;
                        while (System.nanoTime() < at) Thread.onSpinWait();
                        while (System.nanoTime() < stop && ch[i].getState(false) != ConnectivityState.IDLE) {
                            var call = use[i].newCall(ExerciseServiceGrpc.getStartAnalysisMethod(), CallOptions.DEFAULT);
                            if (ch[i].getState(false) != ConnectivityState.IDLE) continue;
                            try {
                                var closed = new CompletableFuture<Status>();
                                call.start(new ClientCall.Listener<>() {
                                    public void onClose(Status s, Metadata m) { closed.complete(s); }
                                }, new Metadata());
                                call.request(2);
                                call.sendMessage(AnalyzeRequest.getDefaultInstance());
                                call.halfClose();
                                seen.computeIfAbsent("응답 " + closed.get(5, TimeUnit.SECONDS).getCode(), k -> new AtomicInteger()).incrementAndGet();
                            } catch (IllegalStateException e) {
                                seen.computeIfAbsent(e.getMessage(), k -> new AtomicInteger()).incrementAndGet();
                            }
                        }
                    }
                    return null;
                }));
            }
            for (Future<?> f : fs) f.get();
            rounds++;
        }
        System.out.println("REPRO-B " + (fixed ? "고친 뒤" : "고치기 전") + " 채널 " + n + "개 × " + rounds + "바퀴, 대기 진입 순간에 겹친 호출: " + seen);
        for (ManagedChannel c : ch) c.shutdownNow();
        server.shutdownNow();
        pool.shutdownNow();
    }
}
